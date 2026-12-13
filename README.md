# SnowLab — ThreeGPU WebGPU Ski & Snowboard Simulator

Built on the WebGPU + React Three Fiber architecture pioneered in **Swell-Lab**, **SnowLab** drops you off the Summit Chairlift for a full alpine descent down a procedurally sculpted mountain to the Base Ski Lift Entrance.

## Features

- **Skiing & Snowboarding Disciplines**:
  - **🎿 Skiing — Pole Plant Timing Boost (`SPACE`)**: Plant your downhill pole right as you initiate a turn to trigger a snappy carving surge and build a flow rhythm streak!
  - **🏂 Snowboarding — Crouch Pump (`SPACE`)**: Hold `SPACE` to load board camber through carves and terrain rollers, then release to spring out with speed!
- **Custom Board & Ski Shape Lab**: Dynamically reshape your snowboard (True Twin Park, Directional Freeride, Swallowtail Pow Fish, Alpine GS Carver, Short Jib Blunt) or skis — adjusting length, waist width, nose fullness, rocker curl, and tail cutout (`Round`, `Blunt`, `Swallowtail`, `Pin`) with live 3D geometry and real handling changes.
- **Racing Gates & Speed Checking (`↓` / `S`)**: Carve through alternating red & blue Giant Slalom racing gates and throw sideways hockey-stop speed checks to nail tight lines.
- **Terrain Park Jumps, Grabs, Spins & Rails**: Pop off kickers (`A`), spin (`←`/`→`), hold `SPACE` or `G` mid-air for **Indy, Method, Melon, Mute, Japan & Tail Grabs**, and lock onto down-rails, rainbow rails, and fun-boxes with 90° boardslides!
- **Trees, Jerrys, Bears & Snowball Immunity (`F`)**: Thread snow-laden alpine glades, dodge or launch earned snowballs (`F` / `Shift`) at Jerrys and charging mountain bears to activate a **Frost Immunity Shield**!
- **Summit Ski Lift Exit → Base Ski Lift Entrance**: Unload off the moving chairlift at the summit and carve cleanly into the glowing Base Lift Entrance corral to catch your chair back up (+1,500 pts).

## Controls

| Key | Action |
| --- | --- |
| `←` / `→` | Carve / Mid-air Spin / Rail Boardslide |
| `↑` / `W` | Speed Tuck |
| `↓` / `S` | Speed Check / Hockey-Stop Brake |
| `SPACE` | Ski Pole Plant Timing Boost / Snowboard Crouch Pump / Mid-air Grab |
| `A` | Ollie / Jump / Pop Off Rail |
| `G` | Mid-air Grab |
| `F` / `Shift` | Launch Snowball (Bonk Jerrys & Bears + Frost Shield) |
| `C` | Cycle Camera (`Chase` / `Wide` / `GoPro POV`) |
| `R` | Reset to Summit Chairlift |

## Development

```bash
npm install --legacy-peer-deps
npm run dev
npm run build
```
