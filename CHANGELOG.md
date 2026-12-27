# Changelog

## [0.10.0](https://github.com/danielgnth/ha-cards/compare/v0.9.0...v0.10.0) (2026-12-27)

### Features

* **areas:** activate manual schedule overrides directly and separate trial preview ([c58a08e](https://github.com/danielgnth/ha-cards/commit/c58a08e7ad87e5b88117fc799b8aca399cbbf1e5))
* **areas:** open shutters with their window, two contacts per window, and more entities per room ([e38bad3](https://github.com/danielgnth/ha-cards/commit/e38bad3c5e0708e5a957976875e8f89c04e30ee1))
* **areas:** show Today bar, active overrides, preset overrides and manual switches on room pages ([250e46f](https://github.com/danielgnth/ha-cards/commit/250e46fad9bf06e7a49bb1f31a77ce89082bfc3c))
* **editor:** look closely at one building on the plan of the outdoors ([259b128](https://github.com/danielgnth/ha-cards/commit/259b128405c55a040c66a58d3dbbf5d1b7ecc12e))
* **offline:** use growing reconnect waits, immediate wake-up and a retry button ([327e193](https://github.com/danielgnth/ha-cards/commit/327e1935e7434fcf97343a7407823fe929bf0f5b))

### Bug Fixes

* **areas:** give a thermostat that heats several areas only to its own ([acbdac2](https://github.com/danielgnth/ha-cards/commit/acbdac23b1ce12ee776fdd7d0c3303c6bde5471c))
* **editor:** offer all areas, and take over from Home Assistant at any time ([3f00bd7](https://github.com/danielgnth/ha-cards/commit/3f00bd7177ffe8aed6926cc3870d79a656876fc7))

## [0.9.0](https://github.com/danielgnth/ha-cards/compare/v0.8.0...v0.9.0) (2026-12-27)

### Features

* **areas:** show all rooms by floor, each with its schedules and where it is ([50acff9](https://github.com/danielgnth/ha-cards/commit/50acff9f9250b3d5e003258430c2e85242f1e3a1))
* **editor:** say next to each section which areas it shows, and preview a Fire HD 8 ([e26492e](https://github.com/danielgnth/ha-cards/commit/e26492e1ce1e860f44f110196478aeeacd36e7e1))
* let an assistant look at the setup over MCP, to help with problems ([eaaaa1d](https://github.com/danielgnth/ha-cards/commit/eaaaa1dc84ad5280bce7fe3ebe999566cfb6f2cf))
* link a wall display where it hangs on the floor plan, and say in which area each one is ([ddb826d](https://github.com/danielgnth/ha-cards/commit/ddb826de015c18069f659f307e1092ee6efe389b))
* show a single room of a plan close up, and parts of a panel only where two columns fit ([a6d72c4](https://github.com/danielgnth/ha-cards/commit/a6d72c4136a90d027ad159f324a2a89a4f95890e))

### Bug Fixes

* **areas:** keep furniture within reach that stands on a rug ([2b481c9](https://github.com/danielgnth/ha-cards/commit/2b481c9cbd681bdec466aff6c4e4ddaae907fa9a))
* **areas:** show the icons that entities and areas have in Home Assistant ([e9c6be5](https://github.com/danielgnth/ha-cards/commit/e9c6be5f621907c23501d313cebca9c4aef1b424))
* **areas:** take over schedules of Chauffage for thermostats that only have an area in Home Assistant ([601a391](https://github.com/danielgnth/ha-cards/commit/601a391b7c890bbca04a1c11b886fce749dca2ec))

## [0.8.0](https://github.com/danielgnth/ha-cards/compare/v0.7.0...v0.8.0) (2026-12-27)

### Features

* **areas:** build the house from walls, floors and roofs, and see it in three dimensions ([8adb104](https://github.com/danielgnth/ha-cards/commit/8adb1043b85a455d54bc1c1dd9758ce423b9a39e))
* **areas:** describe the house once in Better Areas, and schedule heating and shutters ([6b835f5](https://github.com/danielgnth/ha-cards/commit/6b835f5cd223a317a62ee2fcf980ded8daef39a1))
* **areas:** draw the house from maps or from the drawing of an architect ([cf51e05](https://github.com/danielgnth/ha-cards/commit/cf51e0510cb846520c5e7ceabae11b970a6ea9b7))
* **areas:** keep houses next door whole, and the sun far enough away ([92f62e0](https://github.com/danielgnth/ha-cards/commit/92f62e02785db3b2a922ff6e3c12e961c0954deb))
* **areas:** put several lamps on the same switch ([6c8ccad](https://github.com/danielgnth/ha-cards/commit/6c8ccad6b7d770f773ccf58c04541c14913650a7))
* **areas:** show the way of the sun over the house, and draw while time goes on ([22f7111](https://github.com/danielgnth/ha-cards/commit/22f71110bdc4d098204c5c506c76fa991eb4f9a5))
* **areas:** stairs in every shape, openings in floors, and chimneys through the whole house ([71ac419](https://github.com/danielgnth/ha-cards/commit/71ac419110868db929f666f4b2b59f486dc2d56e))
* **areas:** turn the grid, and put a house from a map straight on it ([aede8a6](https://github.com/danielgnth/ha-cards/commit/aede8a6aa24302c37fefefb5cae06be0cfe62c7c))
* **lights:** draw a floor plan, and switch lights where they are ([1cbdd52](https://github.com/danielgnth/ha-cards/commit/1cbdd523532777334e90564f23fe81d2c7a8ed45))
* **notifications:** choose how loud a display speaks ([edc74ff](https://github.com/danielgnth/ha-cards/commit/edc74ff32af9bdea057b235f422a954ab4698081))
* turn the screens of Shelly Wall Displays on and off, and place panels on the plan ([88494d9](https://github.com/danielgnth/ha-cards/commit/88494d9afa2b92d6c5ede58194930aaa4a066646))

### Bug Fixes

* **areas:** keep a house and what is around it together, and lamps in their rooms ([8b93f0a](https://github.com/danielgnth/ha-cards/commit/8b93f0a694126999e9a11b70c25f1b87ad81e9b9))
* **areas:** only darken walls where they meet the real ground ([5725560](https://github.com/danielgnth/ha-cards/commit/572556083360910fec2db2e4ebe7a13c0fbf1597))
* **areas:** turn a garden without a house correctly, and say more reliably what is saved ([98853d4](https://github.com/danielgnth/ha-cards/commit/98853d4f785ca13e4671644813c5cabeb9e4ccbe))
* **editor:** follow in the preview after the editor was in the background ([9270339](https://github.com/danielgnth/ha-cards/commit/9270339365339f3fb9e8234b14c31bbe57ad021a))
* ignore taps on a room that is about to give way to another ([d35f6a8](https://github.com/danielgnth/ha-cards/commit/d35f6a83094b190330e4470ae85b101a8e884264))
* **lights:** keep every light of a floor plan within reach ([f3d9710](https://github.com/danielgnth/ha-cards/commit/f3d9710dcca08c7c39605ff9723b6729a6253612))
* **notifications:** keep one that arrives just as the one before ends ([2411774](https://github.com/danielgnth/ha-cards/commit/24117741e35200d160d69a9dfce856f6a3fef167))
* say that it is saved next to the button, without moving the page ([1fe282e](https://github.com/danielgnth/ha-cards/commit/1fe282e4192e4ba017560fbd64e28b224a1a5c89))
* **status:** only call the house safe if that is sure ([f83a9c2](https://github.com/danielgnth/ha-cards/commit/f83a9c2e459a1f60e1dcc19487de512f19b01184))
* stay in the editor while a room is saved, instead of jumping to the overview ([be252c0](https://github.com/danielgnth/ha-cards/commit/be252c0cf45a5e527b0e55e57a6cfeecb2680e6f))

## [0.7.0](https://github.com/danielgnth/ha-cards/compare/v0.6.0...v0.7.0) (2026-12-25)

### Features

* **editor:** change the size of buttons and tabs, for all rooms or for one ([8a5c88f](https://github.com/danielgnth/ha-cards/commit/8a5c88f1a7595e2829793ec7cc8a73c334c533e0))
* **editor:** name several sections for lights and for heating in a room ([ffb383f](https://github.com/danielgnth/ha-cards/commit/ffb383f955b59f5a82a2958b0729546e1d833a49))
* **lights:** show the brightness in the corner, and no text for on and off ([c0a03ec](https://github.com/danielgnth/ha-cards/commit/c0a03ecbc62df3b9f0fdec02c354f6a28fe6e5d9))
* **notifications:** tell displays about open windows, the doorbell and whatever automations send ([d2d4b6b](https://github.com/danielgnth/ha-cards/commit/d2d4b6b78ce277b335ba5de2ba9cb1e24a0ff10c))

### Bug Fixes

* **cameras:** open a video again after its card was hidden ([51e8eff](https://github.com/danielgnth/ha-cards/commit/51e8eff3ebf4d3a2f10d1c3a34c265d56d009e88))
* close a popup when its light, shutter, thermostat or camera leaves the room ([f5226ff](https://github.com/danielgnth/ha-cards/commit/f5226ffd4fd9f7d333c0605605005e8367b5bfd0))
* **covers:** keep open and close for shutters that are not the ones shown ([d401d0e](https://github.com/danielgnth/ha-cards/commit/d401d0ef8e3b00ff95339490915c70478f6d4362))
* do not get stuck when a popup loses the finger that pulls it ([aa3121d](https://github.com/danielgnth/ha-cards/commit/aa3121de2f2e74d8c9774c4c56daad85f4b7ec7e))
* **editor:** do not bring back a thermostat or sensor that was removed ([112b460](https://github.com/danielgnth/ha-cards/commit/112b4607a330d03f7aee308d04bf02b69aedd1d9))
* **editor:** drop tabs of deleted rooms also from drafts that are saved later ([ba95db8](https://github.com/danielgnth/ha-cards/commit/ba95db88e0fdbdb818867a5ef52ac5168351b79b))
* **editor:** end what the preview receives when the editor is left ([5f3039b](https://github.com/danielgnth/ha-cards/commit/5f3039bd6a07b830b1fe439092024028662a61d6))
* **editor:** keep the preview to the chosen room, in the right size ([8f3b10d](https://github.com/danielgnth/ha-cards/commit/8f3b10d53f6393f43643741deab725e5ac46c341))
* **editor:** keep what is typed while a room is being saved or filled in ([0b14917](https://github.com/danielgnth/ha-cards/commit/0b1491762c9735a83c58bd0491ad6144ab8e4042))
* **editor:** let a room have the usual voice in spite of a global one, and save only once ([e6ae4a4](https://github.com/danielgnth/ha-cards/commit/e6ae4a4ce02c4a321d2f2a4f77cfa36a3b9d3d86))
* **editor:** show the chosen room in the preview, not a tab of the one before ([d424e1f](https://github.com/danielgnth/ha-cards/commit/d424e1fd4ef4caecc6f7cbe9d29119f8b5bfa9b0))
* follow changes of a display's own room while another tab is open ([48b2fe3](https://github.com/danielgnth/ha-cards/commit/48b2fe3f4f1ad4d2e5ee49801e2357e247ca0e30))
* keep different icons for an entity that is on the page twice ([077a5c4](https://github.com/danielgnth/ha-cards/commit/077a5c44bf936dbc5eeb30703973681c77015b1d))
* keep every button within reach, however large they are set ([d7d52a8](https://github.com/danielgnth/ha-cards/commit/d7d52a820b776709b4c99d3db55937e8867df7b1))
* keep the answer to an action with the room and button it belongs to ([70eeab9](https://github.com/danielgnth/ha-cards/commit/70eeab931aee63c5971144d9c54fc4bfc2e64365))
* keep the text of buttons that have no icon ([6346594](https://github.com/danielgnth/ha-cards/commit/634659452e8c5abb91dafcf435cc6f518791abc9))
* **lights:** go back to the color a light has when it refuses another ([3a19ed5](https://github.com/danielgnth/ha-cards/commit/3a19ed52bba367b2f36e9e0fd9eaaa234cccc2a2))
* **notifications:** bring the video of the camera that rings to the front ([25fac14](https://github.com/danielgnth/ha-cards/commit/25fac1462908ff641261b796fb93ce680d4c08db))
* **notifications:** come to the front again when the doorbell rings a second time ([425db0e](https://github.com/danielgnth/ha-cards/commit/425db0e8c43e2ef4895c22bc0eccc43a3d8a06fe))
* **notifications:** describe the actions where Home Assistant looks for them ([e2fde36](https://github.com/danielgnth/ha-cards/commit/e2fde36878e8eed1a65b41083bd11d48481c6bfa))
* **notifications:** hide an open window also if the reminder is switched off meanwhile ([566f993](https://github.com/danielgnth/ha-cards/commit/566f9934cf6640d3b1f98259ff31314f91e30801))
* **notifications:** lead back to the video when somebody rings while it is open ([ac6a153](https://github.com/danielgnth/ha-cards/commit/ac6a153083be002cab009821a2149f764d12c06f))
* **notifications:** never open a second video of a camera, or block the page after one ([b4689ff](https://github.com/danielgnth/ha-cards/commit/b4689ffe893f8bfa7ea1bdb92b36c817d789c21a))
* **notifications:** never show an outdated one again, or one of a deleted room ([73dfad1](https://github.com/danielgnth/ha-cards/commit/73dfad1da0ba65edd08f5a53c62b28906b13a3f8))
* **notifications:** reach all rooms if none is chosen, as described ([c82541c](https://github.com/danielgnth/ha-cards/commit/c82541cc3617368ff4332643313825f28e2d6729))
* **notifications:** receive only the camera that is shown ([e4f9e4c](https://github.com/danielgnth/ha-cards/commit/e4f9e4ce69158f726bce7dd1926e585525ed31e9))
* **notifications:** respect what a user may see, and changed settings of a single room ([fb27fe4](https://github.com/danielgnth/ha-cards/commit/fb27fe4d7edfa4621be97b63476dddbb9c1919ef))
* **offline:** show the screen also if an old browser does not know the time zone ([657dfea](https://github.com/danielgnth/ha-cards/commit/657dfea7bcab5a0988422cbe8ff7308140c83cc2))
* **pairing:** show the code also after an outage ([2c1eff5](https://github.com/danielgnth/ha-cards/commit/2c1eff5b3f93eef22c74f02ea707aa31dde3bf9f))
* **popup:** close a list or camera for good once it is no longer part of the room ([4b4275e](https://github.com/danielgnth/ha-cards/commit/4b4275eab6042f7e79b663d5685add28317013e6))
* **popup:** let a popup slide out again after it was pulled down a little ([cd154de](https://github.com/danielgnth/ha-cards/commit/cd154de1dc75a4300d00867e90271be296a68309))
* **popup:** open only what was asked for last, and the camera of the doorbell without delay ([cd8588b](https://github.com/danielgnth/ha-cards/commit/cd8588bb9c0a2f1a470049bfd0d361a395277799))
* **popup:** stay open after the long press that opened it ([c48bd8a](https://github.com/danielgnth/ha-cards/commit/c48bd8aba596c4dd8375ad8d078b58356577150e))
* show icons also when Home Assistant's own scripts arrive last ([36f76ea](https://github.com/danielgnth/ha-cards/commit/36f76ea33c39ebb2e87fd5f2b702ca16bac3e618))
* show only what is known about lights, cameras and the house ([a7c25f4](https://github.com/danielgnth/ha-cards/commit/a7c25f4b1efaa006f3b4e7786d79d39d6644bd46))
* show the tabs of a room that was open behind a tab before ([1c02a2e](https://github.com/danielgnth/ha-cards/commit/1c02a2e170a330b7e9c6d009cef24121c10d41b4))
* start nothing for a card that Home Assistant took out of the page ([5b33616](https://github.com/danielgnth/ha-cards/commit/5b336162a3e4df6b1bed390f16359ec4f332fe68))
* stop everything when no room is chosen any more ([170c855](https://github.com/danielgnth/ha-cards/commit/170c8557a8979d6b6875d543b916c802528ee82a))

### Performance Improvements

* ignore states in the house that no display asked for ([0f485da](https://github.com/danielgnth/ha-cards/commit/0f485daf7b15d78f29d2e4f3f3fe5eabf559c509))
* let sliders look up the zoom once per touch, and popups render only what changes ([dfedc9f](https://github.com/danielgnth/ha-cards/commit/dfedc9f7d93e7da092b17d23944290d7376c59ae))

## [0.6.0](https://github.com/danielgnth/ha-cards/compare/v0.5.0...v0.6.0) (2026-12-24)

### Features

* **actions:** switch modes and run scripts, also for the lights and shutters of all rooms ([912dbfa](https://github.com/danielgnth/ha-cards/commit/912dbfa5cc722186dbf356ce34691f1f155473f7))
* **cameras:** show pictures of cameras, and live video in a popup ([c0f4c34](https://github.com/danielgnth/ha-cards/commit/c0f4c34c5fbb48d2c191843602b7a47412e5165f))
* **editor:** add pages that belong to the house instead of a room ([0670de2](https://github.com/danielgnth/ha-cards/commit/0670de21ee8dbe06f95c3a46b3e3bb06a045d877))
* **status:** show low batteries, open windows, updates and more of the whole house ([07d41d2](https://github.com/danielgnth/ha-cards/commit/07d41d232f79b8809041058868b452829778d9d6))

### Bug Fixes

* **room:** share the lines of scenes and lights evenly ([f1fdf2a](https://github.com/danielgnth/ha-cards/commit/f1fdf2aeef15887f220ab8e574bd11699781d01c))

## [0.5.0](https://github.com/danielgnth/ha-cards/compare/v0.4.0...v0.5.0) (2026-12-24)

### Features

* **lights:** switch all lights at once, and hide them in a popup ([d34a0a5](https://github.com/danielgnth/ha-cards/commit/d34a0a5c3aa930adc09bb6be2ee5071ce5198185))
* **lights:** switch on tap and open the popup on hold, in buttons like those of scenes ([d786814](https://github.com/danielgnth/ha-cards/commit/d786814f0f9722ed8e3ae1bf421c7cfa84207f83))
* **tabs:** show only icons, or a short name for each room ([7493187](https://github.com/danielgnth/ha-cards/commit/7493187fc9072579b6d93b77c9651739824dfc9f))

## [0.4.0](https://github.com/danielgnth/ha-cards/compare/v0.3.0...v0.4.0) (2026-12-24)

### Features

* **editor:** do not fill in again what was removed from a room ([c951859](https://github.com/danielgnth/ha-cards/commit/c951859b5b87e0e4ee75e81c7f37c3313af726fa))
* **editor:** fill in switches of an area and prefer Versatile Thermostats ([b102a66](https://github.com/danielgnth/ha-cards/commit/b102a6620fef7b535bbac184ea87bf270c29e432))
* **lights:** show switches as lights ([5523f86](https://github.com/danielgnth/ha-cards/commit/5523f8600cb83c02ca94ed07fafd7c53d78ea4d4))

## [0.3.0](https://github.com/danielgnth/ha-cards/compare/v0.2.0...v0.3.0) (2026-12-24)

### Features

* **climate:** show the target next to the temperature ([a7d6ff6](https://github.com/danielgnth/ha-cards/commit/a7d6ff668ad3adc54dbb6e9a75235baa121e4f86))
* **covers:** collapse the shutters into a popup, with own buttons for all of them ([d6c417a](https://github.com/danielgnth/ha-cards/commit/d6c417a64be557bbf2132c8e53279d3116ef8fbc))
* **editor:** choose the color of a scene from matching ones ([4aa8898](https://github.com/danielgnth/ha-cards/commit/4aa88981cac8f7d6e131c6fa5d01602d1c0c89cc))
* **offline:** show a screen while Home Assistant is out of reach ([b800576](https://github.com/danielgnth/ha-cards/commit/b800576c335ae99c7f8ef8e916ea2b41cfb6f6c6))
* **popup:** close popups by pulling them down anywhere ([f593e39](https://github.com/danielgnth/ha-cards/commit/f593e39556feb33fec049542c176f1d67ef7f0f2))
* **room:** set the language for all displays or per room, and slide between tabs ([d19fd92](https://github.com/danielgnth/ha-cards/commit/d19fd924afaaa4cda453561045e773cae07cb845))

### Bug Fixes

* **covers:** keep shutters where the finger lets go ([f3acf92](https://github.com/danielgnth/ha-cards/commit/f3acf9235a1d5c68df72d4657a48e1f034de0ea4))
* **lights:** fill the whole row ([f033974](https://github.com/danielgnth/ha-cards/commit/f033974746895b8471c9c9f924e0ac7545c61861))

## [0.2.0](https://github.com/danielgnth/ha-cards/compare/v0.1.0...v0.2.0) (2026-12-24)

### Features

* **covers:** add a compact card and a popup with a window ([c163db6](https://github.com/danielgnth/ha-cards/commit/c163db60068fad68846793f427d2037723ed9915))
* **editor:** add global settings and adjustable spacing ([6e742d3](https://github.com/danielgnth/ha-cards/commit/6e742d356d9ef4d8f87b45ccbed4bbadca4dbb1d))

### Bug Fixes

* **room:** stop the page from jumping between tabs ([799f2c6](https://github.com/danielgnth/ha-cards/commit/799f2c67130fdb7b29b910783d380e0c1b97160e))

## 0.1.0 (2026-12-24)

### Features

* add a clock, movable sections and a heating popup ([2f01ca0](https://github.com/danielgnth/ha-cards/commit/2f01ca0f182d7fecd897cbfabb55ddac2c8228cc))
* add fast per-room dashboards for wall displays ([eedb6bc](https://github.com/danielgnth/ha-cards/commit/eedb6bc6c37bcc7941d72d593ec78a5536e09518))
* log in displays with a code ([05f5f3c](https://github.com/danielgnth/ha-cards/commit/05f5f3cfd8b67efa06d54b30704621d9a94c24b5))

### Bug Fixes

* drop removed fields when taking over rooms from before the editor ([45a28c4](https://github.com/danielgnth/ha-cards/commit/45a28c44131f8f47bef915748291bd70bea67c3a))
