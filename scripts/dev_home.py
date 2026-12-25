"""Run a throwaway Home Assistant with a configured room.

Sets up everything a new installation asks for: the user, the integration and two
rooms. Used by `pnpm dev:home` and by the end-to-end tests.
"""

import argparse
import asyncio
from datetime import UTC, datetime
import json
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time
from typing import Any
import urllib.error
import urllib.parse
import urllib.request

import aiohttp

from homeassistant.components import demo

ROOT = Path(__file__).parent.parent
STARTUP_TIMEOUT = 120
SETUP_DONE = "set up"
USER = {"name": "Developer", "username": "dev", "password": "dev", "language": "en"}

ROOM = {
    "icon": "mdi:sofa",
    "show_in_sidebar": True,
    "clock": True,
    "scenes": [
        {"entity": "scene.on", "color": [255, 235, 59]},
        {"entity": "scene.relaxing", "color": [255, 165, 0]},
        {"entity": "scene.night_light", "color": [0, 188, 212]},
        {"entity": "scene.off", "color": [33, 150, 243]},
    ],
    "lighting": [
        {
            "lights": [
                {"entity": "light.ceiling"},
                {"entity": "light.desk"},
                {"entity": "light.strip"},
            ]
        }
    ],
    "covers": [
        {"entity": "cover.window", "name": "Window"},
        {"entity": "cover.door", "name": "Door"},
    ],
    "heating": [
        {
            "climate": "climate.heating",
            "temperature": "sensor.room_temperature",
            "humidity": "sensor.room_humidity",
        }
    ],
    "climate_presets": ["none", "eco", "comfort", "away"],
    "openings_after": 10,
    "doorbells": [{"entity": "input_button.doorbell", "camera": "camera.front_door"}],
    "links": ["garden"],
}

LINKED_ROOM = {
    "icon": "mdi:grass",
    "show_in_sidebar": False,
    "plan": {
        "shapes": [
            {"kind": "area", "x": 0, "y": 0, "width": 24, "height": 19},
            {
                "kind": "area",
                "name": "Patio",
                "action": "script.sun_protection",
                "x": 4,
                "y": 7.5,
                "width": 15,
                "height": 5.5,
            },
            {
                "kind": "building",
                "name": "House",
                "x": 3,
                "y": 13,
                "width": 17,
                "height": 6,
            },
            {
                "kind": "building",
                "name": "Shed",
                "x": 19,
                "y": 1.5,
                "width": 4,
                "height": 4,
            },
        ],
        "lights": [
            {
                "entity": "light.desk",
                "name": "Flood light",
                "icon": "mdi:light-flood-up",
                "x": 6,
                "y": 13,
                "shape": "beam",
                "reach": 13,
                "direction": 340,
            },
            {
                "entity": "switch.wall_lamp",
                "name": "Gate",
                "x": 17,
                "y": 13,
                "shape": "beam",
                "reach": 13,
                "direction": 20,
            },
            {
                "entity": "light.strip",
                "name": "String lights",
                "icon": "mdi:string-lights",
                "x": 11.5,
                "y": 9.5,
                "reach": 7,
            },
        ],
    },
    "covers": [
        {"entity": "cover.garden", "name": "Awning"},
        {"entity": "cover.terrace", "name": "Terrace"},
    ],
}

# Shutters behind their heading, a lamp that is a switch, in German. Lights and
# heating in two sections each.
FOLDED_ROOM = {
    "icon": "mdi:bed",
    "show_in_sidebar": False,
    "language": "de",
    "lighting": [
        {"name": "Wand", "lights": [{"entity": "switch.wall_lamp"}]},
        {
            "name": "Ambiente",
            "lights": [{"entity": "light.strip"}, {"entity": "light.desk"}],
        },
    ],
    "covers": ROOM["covers"],
    "covers_collapsed": True,
    "cover_actions": [
        {"entity": "scene.half_closed", "name": "Halb"},
        {"entity": "script.sun_protection", "icon": "mdi:weather-sunny"},
    ],
    "heating": [
        {"name": "Heizkörper", "climate": "climate.heating"},
        {"name": "Fußboden", "climate": "climate.floor_heating"},
    ],
    "links": ["garden"],
}


# Belongs to no room, but to the whole house.
PAGE = {
    "is_page": True,
    "icon": "mdi:home",
    "show_in_sidebar": False,
    "plan": {
        "name": "Ground floor",
        "tap": "room",
        "shapes": [
            {
                "name": "Living room",
                "icon": "mdi:sofa",
                "x": 0,
                "y": 0,
                "width": 14,
                "height": 11,
            },
            {
                "name": "Kitchen",
                "icon": "mdi:silverware-fork-knife",
                "x": 14,
                "y": 0,
                "width": 10,
                "height": 7.5,
            },
            {
                "name": "Hallway",
                "icon": "mdi:door",
                "action": "scene.off",
                "x": 14,
                "y": 7.5,
                "width": 10,
                "height": 3.5,
            },
        ],
        "lights": [
            {"entity": "light.ceiling", "x": 7, "y": 5, "reach": 10},
            {"entity": "light.strip", "x": 2.5, "y": 8.5, "reach": 7},
            {"entity": "switch.wall_lamp", "x": 19, "y": 2, "reach": 9},
        ],
    },
    "actions": [
        {"entity": "input_boolean.guests", "icon": "mdi:account-multiple"},
        {"entity": "script.sun_protection", "color": [255, 193, 7]},
    ],
    "house_actions": ["lights_off", "covers_close", "covers_open"],
    "status": ["batteries", "openings", "updates", "alarms"],
    "cameras": [{"entity": "camera.front_door", "name": "Front door"}],
}


class Client:
    """Minimal Home Assistant REST client."""

    def __init__(self, url: str) -> None:
        self.url = url
        self._token: str | None = None

    def request(self, path: str, data: Any = None, *, form: bool = False) -> Any:
        headers = {"Content-Type": "application/json"}
        body = None if data is None else json.dumps(data).encode()
        if form:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
            body = urllib.parse.urlencode(data).encode()
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        request = urllib.request.Request(self.url + path, body, headers)
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)

    def wait_until_ready(self, process: subprocess.Popen[bytes]) -> None:
        deadline = time.monotonic() + STARTUP_TIMEOUT
        while time.monotonic() < deadline:
            if process.poll() is not None:
                sys.exit(f"Home Assistant stopped with code {process.returncode}")
            try:
                self.request("/manifest.json")
            except OSError, ValueError:
                time.sleep(0.5)
            else:
                return
        sys.exit("Home Assistant did not start in time")

    def wait_until_running(self) -> None:
        """Wait for everything that is set up after the web server."""
        deadline = time.monotonic() + STARTUP_TIMEOUT
        while time.monotonic() < deadline:
            if self.request("/api/config")["state"] == "RUNNING":
                return
            time.sleep(0.5)
        sys.exit("Home Assistant did not finish starting")

    def onboard(self) -> None:
        """Create the user and log in."""
        client_id = f"{self.url}/"
        code = self.request("/api/onboarding/users", {"client_id": client_id, **USER})
        token = self.request(
            "/auth/token",
            {
                "grant_type": "authorization_code",
                "code": code["auth_code"],
                "client_id": client_id,
            },
            form=True,
        )
        self._token = token["access_token"]
        self.request("/api/onboarding/core_config", {})
        self.request("/api/onboarding/analytics", {})
        self.request(
            "/api/onboarding/integration",
            {"client_id": client_id, "redirect_uri": client_id},
        )

    def add_camera(self, picture: Path) -> None:
        """Add a camera, which cannot be done in YAML."""
        flows = "/api/config/config_entries/flow"
        flow = self.request(flows, {"handler": "local_file"})
        data = {"name": "Front door", "file_path": str(picture)}
        self.request(f"{flows}/{flow['flow_id']}", data)

    def add_rooms(self, dev_server: str | None) -> None:
        """Add the integration and its rooms."""
        flows = "/api/config/config_entries"
        flow = self.request(f"{flows}/flow", {"handler": "room_panels"})
        entry = self.request(f"{flows}/flow/{flow['flow_id']}", {})
        entry_id = entry["result"]["entry_id"]
        if dev_server:
            flow = self.request(f"{flows}/options/flow", {"handler": entry_id})
            self.request(
                f"{flows}/options/flow/{flow['flow_id']}", {"dev_server": dev_server}
            )
        for name, room in (
            ("Garden", LINKED_ROOM),
            ("Living room", ROOM),
            ("Bedroom", FOLDED_ROOM),
            ("House", PAGE),
        ):
            self.command("room_panels/editor/save", name=name, config=room)
            # Saving reloads the integration.
            time.sleep(0.5)

    def command(self, command: str, **data: Any) -> Any:
        """Send one WebSocket command, as the editor does."""

        async def send() -> Any:
            async with (
                aiohttp.ClientSession() as session,
                session.ws_connect(f"{self.url}/api/websocket") as socket,
            ):
                await socket.receive_json()
                await socket.send_json({"type": "auth", "access_token": self._token})
                await socket.receive_json()
                await socket.send_json({"id": 1, "type": command, **data})
                return await socket.receive_json()

        response = asyncio.run(send())
        if not response["success"]:
            sys.exit(f"{command} failed: {response['error']}")
        return response["result"]


def write_http_settings(config: Path, port: int) -> None:
    """Store the port as a confirmed setting.

    Home Assistant treats a port from YAML as a trial: it asks for confirmation in
    the browser and goes back to the old port after five minutes.
    """
    path = config / ".storage" / "http"
    path.parent.mkdir(exist_ok=True)
    stable = {
        "server_host": ["127.0.0.1"],
        "server_port": port,
        "cors_allowed_origins": [],
        "login_attempts_threshold": -1,
        "ip_ban_enabled": True,
        "ssl_profile": "modern",
        "use_x_frame_options": True,
        "created_at": datetime.now(UTC).isoformat(),
        "error": None,
        "error_message": None,
    }
    data = {"stable": stable, "pending": None, "yaml_migration_done": True}
    path.write_text(
        json.dumps({"version": 2, "minor_version": 2, "key": "http", "data": data})
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8123)
    parser.add_argument("--config", type=Path, default=ROOT / ".homeassistant")
    parser.add_argument("--dev-server", help="load the frontend from this Vite server")
    parser.add_argument("--reset", action="store_true", help="start from scratch")
    arguments = parser.parse_args()

    config: Path = arguments.config
    # Marks the directory as ours, so nothing else is ever changed or deleted.
    marker = config / ".room-panels-dev"
    if config.exists() and any(config.iterdir()) and not marker.exists():
        sys.exit(f"{config} was not created by this script, so it is left alone")
    # Without the note the last setup was interrupted, so it has to start over.
    if marker.exists() and (arguments.reset or marker.read_text() != SETUP_DONE):
        shutil.rmtree(config)
    config.mkdir(parents=True, exist_ok=True)
    marker.touch()
    shutil.copy(ROOT / "dev" / "configuration.yaml", config)
    write_http_settings(config, arguments.port)
    # Home Assistant only reads pictures from here.
    (config / "www").mkdir(exist_ok=True)
    picture = Path(demo.__file__).parent / "demo_0.jpg"
    shutil.copy(picture, config / "www" / "camera.jpg")
    components = config / "custom_components"
    if not components.exists():
        components.symlink_to(ROOT / "custom_components", target_is_directory=True)

    command = [sys.executable, "-m", "homeassistant", "-c", str(config)]
    process = subprocess.Popen(command)  # noqa: S603
    signal.signal(signal.SIGTERM, lambda *_: process.terminate())
    try:
        client = Client(f"http://127.0.0.1:{arguments.port}")
        client.wait_until_ready(process)
        if marker.read_text() != SETUP_DONE:
            client.onboard()
            client.wait_until_running()
            client.add_camera((config / "www" / "camera.jpg").resolve())
            client.add_rooms(arguments.dev_server)
            marker.write_text(SETUP_DONE)
        print(f"\nHome Assistant  {client.url}/room-living-room  (dev / dev)")
        print(f"Wall display    {client.url}/wall/living_room\n", flush=True)
        sys.exit(process.wait())
    except KeyboardInterrupt:
        process.wait()
    finally:
        process.terminate()


if __name__ == "__main__":
    main()
