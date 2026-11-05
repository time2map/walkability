# Walkability score in Barcelona

**https://walkability.time2map.com** (beta: Sant Martí only)

This map scores how pleasant a street is to walk, based on what a walker can see from it. Every 20 m piece of the
pedestrian network gets a score from 0 to 100. You can change the weights. Hover a street to see its isovist, the
area visible from that spot.

## Parameters

| Parameter | What it means | How it is measured |
|---|---|---|
| **Greenery** | How much of the view is green | Share of the visible area under tree canopy, from LiDAR. OSM lawns count half. |
| **Quiet** | How far the street is from traffic noise | Lden 2022 from the official noise map of Barcelona. Lower is better. |
| **Human scale** | No towers looming over you | Height of the tallest buildings within 50 m (p90). Up to 30 m is fine; from 60 m the score is 0. |
| **Enclosure** | Whether the street feels like an outdoor room | Wall height ÷ street width (H/W). Walls are buildings or dense trees. |
| **Water view** | Sea or a lake in sight | Share of directions with water visible within 300 m. 25 % gives the full score. |

## Method

From each observer, 720 rays are cast over a 1 m LiDAR surface model, out to 110 m. Buildings stop a ray, and dense
park groves stop it after 10 m of foliage. Street trees and water do not stop it, because at eye level you look
under the crowns.

Each parameter becomes a score from 0 to 1. Greenery, quiet and enclosure are percentiles within the district.
Human scale and water view use the thresholds in the table. Then:

```
score = 0.25 × greenery + 0.24 × quiet + 0.21 × human scale + 0.15 × enclosure + 0.15 × water view
```

## Data

- LiDAR surface and terrain models 2021–2023: © ICGC (CC BY 4.0)
- Noise map 2022: © Ajuntament de Barcelona (CC BY 4.0)
- Streets, buildings and parks: © OpenStreetMap contributors (ODbL)
