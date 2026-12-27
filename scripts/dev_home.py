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
from dev_plans import draw_house

from homeassistant.components import demo

ROOT = Path(__file__).parent.parent
STARTUP_TIMEOUT = 120
SETUP_DONE = "set up"
USER = {"name": "Developer", "username": "dev", "password": "dev", "language": "en"}

ROOM = {
    "icon": "mdi:sofa",
    "show_in_sidebar": True,
    "clock": True,
    "climate_presets": ["none", "eco", "comfort", "away"],
    "openings_after": 10,
    "doorbells": [{"entity": "input_button.doorbell", "camera": "camera.front_door"}],
    "links": ["garden"],
    "sections": [
        {
            "id": "scenes",
            "kind": "scenes",
            "column": "left",
            "items": [
                {"entity": "scene.on", "color": [255, 235, 59]},
                {"entity": "scene.relaxing", "color": [255, 165, 0]},
                {"entity": "scene.night_light", "color": [0, 188, 212]},
                {"entity": "scene.off", "color": [33, 150, 243]},
            ],
        },
        {
            "id": "lights",
            "kind": "lights",
            "column": "left",
            "items": [
                {"entity": "light.ceiling"},
                {"entity": "light.desk"},
                {"entity": "light.strip"},
            ],
        },
        {
            "id": "covers",
            "kind": "covers",
            "column": "right",
            "items": [
                {"entity": "cover.window", "name": "Window"},
                {"entity": "cover.door", "name": "Door"},
            ],
        },
        {
            "id": "climate",
            "kind": "climate",
            "column": "right",
            "temperature": "sensor.room_temperature",
            "humidity": "sensor.room_humidity",
            "items": [{"entity": "climate.heating"}],
        },
    ],
}

LINKED_ROOM = {
    "icon": "mdi:grass",
    "show_in_sidebar": False,
    "sections": [
        {
            "id": "covers",
            "kind": "covers",
            "column": "right",
            "items": [
                {"entity": "cover.garden", "name": "Awning"},
                {"entity": "cover.terrace", "name": "Terrace"},
            ],
        }
    ],
}

FOLDED_ROOM = {
    "icon": "mdi:bed",
    "show_in_sidebar": False,
    "language": "de",
    "links": ["garden"],
    "sections": [
        {
            "id": "lights",
            "kind": "lights",
            "column": "left",
            "name": "Wand",
            "items": [{"entity": "switch.wall_lamp"}],
        },
        {
            "id": "lights1",
            "kind": "lights",
            "column": "left",
            "name": "Ambiente",
            "items": [{"entity": "light.strip"}, {"entity": "light.desk"}],
        },
        {
            "id": "covers",
            "kind": "covers",
            "column": "right",
            "covers_collapsed": True,
            "cover_actions": [
                {"entity": "scene.half_closed", "name": "Halb"},
                {"entity": "script.sun_protection", "icon": "mdi:weather-sunny"},
            ],
            "items": [
                {"entity": "cover.window", "name": "Window"},
                {"entity": "cover.door", "name": "Door"},
            ],
        },
        {
            "id": "climate",
            "kind": "climate",
            "column": "right",
            "name": "Heizkörper",
            "items": [{"entity": "climate.heating"}],
        },
        {
            "id": "climate1",
            "kind": "climate",
            "column": "right",
            "name": "Fußboden",
            "items": [{"entity": "climate.floor_heating"}],
        },
    ],
}

PAGE = {
    "is_page": True,
    "icon": "mdi:home",
    "show_in_sidebar": False,
    "sections": [
        {
            "id": "actions",
            "kind": "actions",
            "column": "left",
            "house_actions": ["lights_off", "covers_close", "covers_open"],
            "items": [
                {"entity": "input_boolean.guests", "icon": "mdi:account-multiple"},
                {"entity": "script.sun_protection", "color": [255, 193, 7]},
            ],
        },
        {
            "id": "status",
            "kind": "status",
            "column": "right",
            "status": ["batteries", "openings", "updates", "alarms"],
        },
        {
            "id": "cameras",
            "kind": "cameras",
            "column": "right",
            "items": [{"entity": "camera.front_door", "name": "Front door"}],
        },
    ],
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

    def add_display(self) -> None:
        """Add a wall display that is not there, see `dev/shelly`."""
        self.request("/api/config/config_entries/flow", {"handler": "shelly"})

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
            (
                "Downstairs",
                {
                    "show_in_sidebar": False,
                    "sections": [
                        {
                            "id": "plan",
                            "kind": "plan",
                            "column": "left",
                            "plan": "downstairs",
                            "tap": "room",
                        }
                    ],
                },
            ),
            (
                "Lounge",
                {
                    "show_in_sidebar": False,
                    "sections": [
                        {
                            "id": "plan",
                            "kind": "plan",
                            "column": "left",
                            "plan": "downstairs",
                            "areas": ["living_room"],
                        }
                    ],
                },
            ),
            (
                "Landing",
                {
                    "show_in_sidebar": False,
                    "sections": [
                        {
                            "id": "lights",
                            "kind": "lights",
                            "column": "left",
                            "items": [{"entity": "light.desk"}],
                        },
                        {
                            "id": "plan",
                            "kind": "plan",
                            "column": "right",
                            "plan": "downstairs",
                            "areas": ["living_room"],
                            "when": "wide",
                        },
                    ],
                },
            ),
            (
                "Hallway",
                {
                    "show_in_sidebar": False,
                    "sections": [
                        {
                            "id": "shutters",
                            "kind": "covers",
                            "column": "left",
                            "areas": ["living_room", "kitchen"],
                        },
                        {
                            "id": "heating",
                            "kind": "climate",
                            "column": "right",
                            "areas": ["living_room", "bedroom"],
                        },
                    ],
                },
            ),
        ):
            self.command("room_panels/editor/save", name=name, config=room)
            # Saving reloads the integration.
            time.sleep(0.5)

    def add_house(self) -> None:
        """Place the development rooms on two floors and the garden beside them."""
        ground = self.command(
            "config/floor_registry/create", name="Ground floor", level=0
        )["floor_id"]
        upper = self.command("config/floor_registry/create", name="Upstairs", level=1)[
            "floor_id"
        ]
        snapshot = self.command("room_panels/areas/subscribe")
        existing = {area["name"].casefold(): area["id"] for area in snapshot["areas"]}

        def area(name: str, floor: str, **settings: str) -> str:
            if name.casefold() in existing:
                self.command(
                    "config/area_registry/update",
                    area_id=existing[name.casefold()],
                    floor_id=floor,
                    **settings,
                )
                return existing[name.casefold()]
            return self.command(
                "config/area_registry/create", name=name, floor_id=floor, **settings
            )["area_id"]

        living = area(
            "Living room",
            ground,
            icon="mdi:sofa",
            temperature_entity_id="sensor.room_temperature",
            humidity_entity_id="sensor.room_humidity",
        )
        kitchen = area("Kitchen", ground, icon="mdi:silverware-fork-knife")
        garden = area("Garden", ground, icon="mdi:tree")
        bedroom = area("Bedroom", upper, icon="mdi:bed")
        hall = area("Hall", ground)
        [display] = [
            device
            for device in self.command("config/device_registry/list")
            if device["name"] == "Hallway display"
        ]
        self.command(
            "config/device_registry/update", device_id=display["id"], area_id=hall
        )
        study = area("Study", ground)
        garage = area("Garage", ground)
        house = snapshot["house"]
        house["areas"] = {
            living: {
                "lights": [{"entity": "light.ceiling"}, {"entity": "light.strip"}],
                "heating": {"climate": "climate.heating"},
            },
            hall: {"presence": {"sensors": ["binary_sensor.hall_motion"]}},
            study: {"presence": {"sensors": ["binary_sensor.study_radar"]}},
            kitchen: {"lights": [{"entity": "switch.wall_lamp"}]},
            bedroom: {
                "lights": [{"entity": "light.desk"}],
                "heating": {"climate": "climate.floor_heating"},
            },
        }
        house["groups"] = [
            {
                "id": "daytime",
                "name": "Living and dining",
                "icon": "mdi:home-heart",
                "areas": [living, kitchen],
            }
        ]

        def row(target: str, *parts: tuple[int, int, str]) -> dict[str, Any]:
            return {
                "target": target,
                "except_areas": [],
                "week": [
                    {
                        "days": list(range(7)),
                        "parts": [
                            {
                                "begin": {"at": start * 60},
                                "end": {"at": end * 60},
                                "value": value,
                            }
                            for start, end, value in parts
                        ],
                    }
                ],
            }

        normal = house["schedules"][-1]
        normal["rows"] = {
            "heating": [
                row(living, (0, 6, "eco"), (6, 22, "comfort"), (22, 24, "eco")),
                row(bedroom, (0, 24, "19")),
            ],
            "shutters": [row("daytime", (0, 8, "0"), (8, 20, "100"), (20, 24, "0"))],
        }
        house["schedules"] = [
            {
                **normal,
                "id": "guests",
                "name": "Guests",
                "color": "#9966cc",
                "condition": {"kind": "manual", "options": {}},
                "rows": {"heating": [row(living, (22, 24, "comfort"))]},
            },
            normal,
        ]
        draw_house(
            house,
            ground,
            upper,
            {
                "lounge": living,
                "kitchen": kitchen,
                "garden": garden,
                "bedroom": bedroom,
                "hall": hall,
                "study": study,
                "garage": garage,
            },
        )
        house["openings"] = [
            {
                "id": "kitchen_window",
                "kind": "window",
                "area": kitchen,
                "contact": "binary_sensor.kitchen_window",
                "shutter": "cover.window",
                "place": {
                    "plan": "downstairs",
                    "wall": "north_east",
                    "side": "right",
                    "at": 2.5,
                    "width": 1.5,
                },
            },
            {
                "id": "garden_door",
                "kind": "door",
                "area": living,
                "shutter": "cover.terrace",
                "place": {
                    "plan": "downstairs",
                    "wall": "south_west",
                    "side": "left",
                    "at": 3,
                    "width": 2,
                },
                "is_double": True,
            },
        ]
        self.command(
            "room_panels/areas/save", house=house, revision=snapshot["revision"]
        )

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
                response = await socket.receive_json()
                if command == "room_panels/areas/subscribe" and response["success"]:
                    return {
                        "success": True,
                        "result": (await socket.receive_json())["event"],
                    }
                return response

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
        components.mkdir()
        for source in (
            ROOT / "custom_components" / "room_panels",
            ROOT / "dev" / "shelly",
        ):
            (components / source.name).symlink_to(source, target_is_directory=True)

    command = [sys.executable, "-m", "homeassistant", "-c", str(config.resolve())]
    # Started from here, it would take the integrations of this folder instead.
    process = subprocess.Popen(command, cwd=config)  # noqa: S603
    signal.signal(signal.SIGTERM, lambda *_: process.terminate())
    try:
        client = Client(f"http://127.0.0.1:{arguments.port}")
        client.wait_until_ready(process)
        if marker.read_text() != SETUP_DONE:
            client.onboard()
            client.wait_until_running()
            client.add_camera((config / "www" / "camera.jpg").resolve())
            client.add_display()
            client.add_rooms(arguments.dev_server)
            client.add_house()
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
