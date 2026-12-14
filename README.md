# Odyssey

*For my brother, who inspired me to make this game.*

I built Odyssey so my brother could learn about the solar system by exploring it himself. He can pilot a ship to Saturn, see its rings up close, and open the Field Guide to learn what they're made of. I wanted the facts to be there when he had a question, right beside the world that made him curious.

**Take the helm. Find your own way through the solar system.**

Odyssey is a 3D browser game where you pilot a spacecraft, explore landing sites, and learn about the worlds you visit. Fly past the Moon, get close to Saturn’s rings, or land on Mars and follow a survey flag to signs of ancient water.

**[Play Odyssey](https://odyssey-explorer-psi.vercel.app/)** · Desktop or laptop with a keyboard and mouse

![Odyssey’s title screen with the Start flight menu beside a view of Earth](docs/images/odyssey-title-screen.png)

## Life aboard Odyssey

- **Plot your own course.** Every destination is available from launch. Fly manually or set a course with autopilot. Open the Field Guide for NASA-backed facts and imagery about the world in view.
- **Set down on Earth, the Moon, or Mars.** Follow survey flags, scan landmarks, or take the hoverboard through Earth’s grasslands with a wrist map to find your way.
- **Step away from the controls.** Walk through the cabin, watch space through the cockpit windows, or rest while autopilot keeps flying.
- **Keep a record of the trip.** The Captain’s Log saves discoveries, encounters, and photos in your browser.

## Your first flight

Open **Destinations**, select a world, and choose **Fly to**. Once you’re parked at Earth, the Moon, or Mars, choose **Land** in the Field Guide, then **Explore** to disembark.

| Control | Action |
| --- | --- |
| **W / S** | Fly forward or in reverse |
| **A / D** | Turn left or right |
| **Q / E** | Pitch up or down |
| **Shift + W** | Boost |
| **Mouse drag** | Steer or rotate a destination preview |
| **P** | Start or cancel autopilot |
| **C** | Switch camera views |
| **F** | Show or hide the Field Guide for the current target |
| **I** | Enter the cabin |
| **L / T** | Open the Captain’s Log or take a photo |

On foot, hold **R** near a survey flag to scan it. On Earth, use **M** for the map, **B** for the backpack, and **H** for the hoverboard. Open **?** in-game for the full flight, cabin, and surface controls.

## Run locally

Odyssey is built with JavaScript, Three.js, and Vite. Use Node.js 20.19+ in the 20.x series or Node.js 22.12+.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The game runs in the browser and requires no API keys or database.

```sh
node --test tests/*.test.js
node scripts/check-audio.mjs
npm run build
```

Vite writes the production build to `dist/`. Run `npm run preview` to try that build locally.

## Science and credits

Odyssey scales planet sizes and orbital distances for navigation. The Field Guide links to NASA references and credits individual images. Future plans include more places to land and more ways to learn on the ground. The [planetary visit notes](docs/PLANET_VISITS.md) describe the science and imagined landscapes behind those destinations.

Solar System Scope / INOVE provides the planet textures under CC BY 4.0. See the [texture attribution](public/planet-textures/ATTRIBUTION.md) and [surface audio credits](public/sounds/surface/ATTRIBUTION.md) for asset details.
