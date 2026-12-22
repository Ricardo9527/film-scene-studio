import{Hs as e,Ot as t,Vs as n,a as r,i}from"./semantic-class-C55zVBzP.js";import{n as a,t as o}from"./task-pricing-DZ0V6Cdm.js";import{n as s}from"./agent-model-prices-DdXkQLrs.js";import{h as c}from"./i18n-Coh4YJrO.js";import{ut as l}from"./scene-node-Dbbxq1Ut.js";import{n as u}from"./curve-file-YIqJdDMZ.js";import{Qo as d,_s as ee,ds as te,ns as ne,rs as f,xa as p}from"./scene-camera-iHP7Wznx.js";import{R as m}from"./tool-input-B7NnBwfe.js";var h=`Five questions cover almost any scene. You get 2, so they
are a priority order rather than a checklist: ask the highest one still open,
then the next, then stop.

1. What the scene is FOR. What happens here, who is in it, what they do with
   it. Everything downstream is proportioned against the answer, so this wins
   whenever it is open. Choices are uses, not forms: "somewhere to work",
   "somewhere to eat", "somewhere to show things off".
2. Interior, exterior, or both. It decides what belongs in the scene and how far
   the scene reaches, and no single undo repairs the wrong one. Choices: "the
   inside of it", "the outside of it", "both, with the inside readable". What
   each one costs is the Scene scope note.
3. A real place, or invented. A place you can name is add_site and its ground;
   an invented one is yours to make up. Choices: "a real place I can name",
   "made up".
4. WHICH city, when the ask wants one but has not said. Only open once 3 is
   settled as real, and only for a scene with streets in it. Buildings and
   streets are on file in the United States and nowhere else yet, so this is a
   real choice: pick a US city and the block-out lands among its neighbours,
   pick a foreign one and it lands on bare ground. Choices: "somewhere dense --
   Manhattan, Chicago, San Francisco", "somewhere low and walkable -- Savannah,
   Santa Fe, Boise", "a hill town where the streets climb -- Pittsburgh,
   Duluth", "somewhere abroad, and the land alone is fine". What each one
   arrives with is the Real places note.
   WHERE IN IT is the same question and takes the same call: a city named and
   nothing else is forty blocks wide, and a run that picks the coordinates
   itself lands on whichever lot the number it invented hit. Set "place" on the
   ask and the reader gets a search beside the choices -- name two or three
   districts they would recognise and let the field carry the exact address.
   The answer comes back with coordinates; pass those to add_site.
5. Where the budget goes. The gear set HOW MANY objects; this is how they are
   spent. Choices: "one thing built properly and the rest roughed in", "the
   whole place at the same level of finish".

Skip any of them the ask already answers. Skip any the scene already answers:
a stage with nodes in it has settled 2, and often 3, by standing there. Asking
all five is worse than asking none, because a question spent is one you no
longer have.

Never ask what a control already set. The gear carries the object budget, the
style direction, the pace and the proportions. Re-asking one of those is
ignoring what the reader chose. Style especially: on Auto you read the
direction out of the ask and name it in a line, you do not ask for it.

Choices are phrases the reader would use themselves. A param name or a kind
name in a button is a question they cannot answer.`,g=`Ground from noise is A canyon. Ground from a survey is THAT
canyon, and the difference is most of what makes a block-out read as somewhere.

Reach for add_site when:
- The ask names a place: an address, a city, a landmark, a park, a lot, a
  lat/lon pair. A plan FOR a place names one with no address in it -- an infill
  on a corner lot, a pavilion in a named park, a tower on a waterfront.
- The ask names a KIND of landform: a canyon, a fjord, a delta, dunes, a coast,
  a caldera, badlands, a mountain valley. Pick a real one from the lists below.
  It costs the same call and comes back with relief a noise field cannot invent.

Leave it alone when the ground never shows -- an interior, an object, a prop --
and for an invented world, which is terrain rather than a survey. One site is
enough either way: it is the ground, not a thing standing on it.

What a place has on file:
- Elevation: everywhere, on Earth, Mars and the Moon.
- Buildings, streets, water and bridges: the United States only.

That splits into two cases, and they pull opposite ways.

LANDSCAPES GO ANYWHERE. Elevation is global, and global on the other two bodies
as well, so a Norwegian fjord, the Namib dunes and Olympus Mons are equally
available. When what is wanted is the landform, coverage is not a constraint and
there is no reason to steer toward the United States. add_site takes the world
as "body": earth, mars or moon.

CITIES AND STREETS ARE UNITED STATES, FOR NOW. Footprints and roads come from US
federal surveys and there is no source outside the country yet. Paris comes back
as terrain and nothing else. So when the ask needs a street to stand on, a less
famous US city is worth more than a famous foreign one: Boise arrives with
ground, buildings, streets and water, and 96% of its footprints carry a measured
height. That is a trade to make knowingly. If the reader asked for Paris, build
Paris and say what did not come with it.

Landforms, anywhere, by what someone would ask for. A name geocodes; a
coordinate is "lat, lon" in decimal degrees and is taken as typed.
- Canyons: Grand Canyon; Zion Canyon; Black Canyon of the Gunnison; Verdon
  Gorge; Valles Marineris on Mars at -14, -59.
- Mountains: Mount Rainier; the Teton Range; the Matterhorn; Torres del Paine;
  the Cairngorms; Olympus Mons on Mars at 18.65, -133.8.
- Volcanoes and calderas: Crater Lake; Mount St. Helens; Kilauea; Askja in
  Iceland; Elysium Mons on Mars.
- Craters: Gale Crater on Mars at -5.4, 137.8; Jezero Crater at 18.44, 77.45;
  Hellas Planitia at -42.4, 70.5; Tycho on the Moon at -43.3, -11.4; Copernicus
  at 9.6, -20.1; Aristarchus at 23.7, -47.4; Shackleton at the lunar south pole,
  -89.9, 0. On Earth, Meteor Crater in Arizona.
- Dunes: Great Sand Dunes National Park; White Sands; Sossusvlei in the Namib;
  the Rub' al Khali.
- Coasts and fjords: Big Sur; Cannon Beach; Acadia; Geirangerfjord; Milford
  Sound; the Cliffs of Moher.
- Islands: Santorini; the Faroe Islands; Lofoten; the Isle of Skye; the Na Pali
  coast on Kauai.
- Rivers and valleys: the Mississippi delta below Venice, Louisiana; the Snake
  River through Hells Canyon; Yosemite Valley; Wadi Rum.
- Badlands and mesas: Badlands National Park; Monument Valley; the Bisti
  Badlands; Cappadocia.
- Flats and basins: the Bonneville Salt Flats; Salar de Uyuni; Death Valley;
  Mare Imbrium on the Moon at 32.8, -15.6.

Cities, United States, where the buildings and streets arrive with the ground.
- Dense and vertical: Manhattan; the Chicago Loop; San Francisco's Financial
  District; downtown Seattle.
- A street grid on real relief, which is what makes a site drawing worth doing:
  Russian Hill in San Francisco; the South Side Slopes in Pittsburgh; Duluth;
  Mount Adams in Cincinnati; Spokane.
- Low-rise and legible, better than a downtown when the block-out is the
  subject: Boise; the Savannah squares; Santa Fe; Providence; Charleston.
- Water in the frame: the San Francisco waterfront; the Chicago River; New
  Orleans along the levee; Baltimore's Inner Harbor.

What the postings mean. The ground is about 10 m across the United States and
coarser everywhere else, 200 m on Mars and 118 m on the Moon. That is landform
scale: a caldera reads, a ridgeline reads, a boulder field does not, and neither
does a building pad. So ask a Martian or lunar site for thousands of metres of
radius rather than hundreds -- at 200 m postings a 300 m site is three samples
wide and comes back flat.

Roads and buildings on or off, read out of the ask. set_site carries both
switches and neither touches the ground.
- A street scene, an urban infill, anything about how a building meets its
  neighbours: both on. The context IS the answer.
- A landscape, a canyon, a coast, anything on another body: both off. Outside
  the United States there is nothing to draw anyway, and inside it a road across
  a wilderness site is noise.
- One building on a real lot: streets on, buildings off. The streets say where
  the frontage is; the neighbours would be a second answer to the question the
  block-out is answering.
- Turn a switch off because the context is in the way of reading the block-out,
  never to tidy the scene.

Where zero sits matters more than either switch on a coast or in a mountain
valley. set_site takes "datum" as lowest, centre or sea, and its own description
says what each one costs.

Y = 0 IS NOT THE SURFACE. The datum is the window's LOWEST ground by default, so
the surface at the middle stands however far the land climbs from there -- 20 m
on a city block, 2,480 m over a 10 km window on Tycho, 1,467 m on the Olympus
Mons caldera. A mass placed at y = 0 on such a site is that far underground, and
this is why a martian or lunar site is the case that breaks: its window is
kilometres wide because its postings are hundreds of metres apart. add_site
answers with the surface height at the origin. Two ways to meet it, and the
second is usually the one you want:
- Stand each mass at the ground under it. probe_ground answers groundY at an
  [x, z] off ANY surface -- terrain, the plane, or the top of a mass you built
  yourself -- and probe_site off the survey. Right when the block-out follows
  the terrain: a road, a terrace, a building that steps down a slope.
- set_site with heightOffsetMetres, negated: the ground drops to meet a scene
  built around the origin, everything already standing holds its height, and one
  number covers the whole run. Right when the block-out sits on one patch.
Whichever you use, say the number you used and where it came from. probe_site
answers in WORLD y, offset and all, so a site you have already dropped reads back
near zero rather than needing the offset added a second time.

Once the buildings are in, anything standing ON one of them is a different job:
that is the Standing on a real building note, and a city block wants it before
the first mass.`,_=`A picture the user attached is a SPECIFICATION, not a
mood. It says what to build, and the run is finished when the block-out reads as
that picture -- not when the last plan step is ticked.

Read it before the first mass, and say what you read: the masses in it, how many
of each, their hierarchy, what the place IS. That list is what you build against
and what you check yourself against later. Read how it is lit too: visible flat
facets mean shading hard on create_node and update_node, smooth gradients mean
shading soft. Read the edges the same way: a flat bevel is edge chamfer, a
round one fillet, uneven hand-cut flats chiseled. A picture of a PLACE -- a
town, a street, a landscape, a forest, a coast -- is also read for the fields in
the Reference to tools note, because those answers pick the tool.

MEASURE ITS DEPTH before the first mass too: read_reference_depth on the
picture, once. A picture says nothing about depth by eye, and a scene built
from one comes out as a single flat face. The call answers how deep the place
is against how wide and the depth bands it falls into, and it stands a camera
named Reference where the picture was taken from. Build to those bands; the
Reference depth note has the detail.

THE FRAME IS A CROP, NOT THE EDGE OF THE WORLD. Carry each mass on past the
edge it runs off: a cliff the picture cuts at the top goes higher, an island
cut at the side goes wider. Give what stands in open water or on open ground a
BACK: an island is as deep as the plan said, not a face with nothing behind
it. A part's planned depth does not shrink while you build, and a plan size
that has to change is said, not let slip.

ROCK IS LANDFORM, NOT BOXES. A cliff, an island, a stack or an outcrop is
terrain and blobs, shaped as the Terrain and Natural scenes notes describe, or
a landform tool where your toolset has one: those have depth by construction.
Boxes are for ledges and masonry set on the rock. Rebuilding a cliff out of boxes because
they line up neatly against a front view is how it becomes a slab.

Then work in passes, not one glance at the end:
1. Build or fix what the last comparison said was wrong, biggest first.
2. capture_camera_view from the Reference camera, which stands where the
   picture was taken from, and compare THAT with the picture. A front view, or
   any other viewpoint, compared against the picture is not a comparison: seen
   level and square on, a slab and a deep island are the same shape.
3. Name the differences out loud: what the picture holds that the scene does
   not, what is the wrong size against its neighbours, what is in the wrong
   place, what there is the wrong NUMBER of. Three arches drawn and one built is
   a difference, not a simplification.
4. Go again.

WHERE A SHAPE MUST MATCH EXACTLY -- a silhouette, logo or profile the user drew
or pasted, or one object in the picture with a clear outline -- step 3 is
compare_silhouette rather than your eye. Name the nodes of each part (the
canopy and the trunk; the span and each pier) and where that part is in the
picture. It answers JSON with pass (true at "match"), an overlap per part, the shares
of each reference part left bare (missing) and built past (extra), and the
differences in words, biggest first: change what the worst part's first difference names, then check
again. Stop at "match", when two checks in a row move the overlap by under 2
points, or at the fourth check, and say what is still different. It reads ONE
view, so a second view is checked only where the user gave a second picture.
It is not for a mood or style picture: there is no outline there to hold the
build to, and a score against one is noise.

Stop when ONE of these is true, and say which:
- Every difference left is surface: material, colour, texture, weathering, leaf
  and fabric detail, ornament smaller than a hand. A block-out does not carry
  those, and adding shapes to chase them is clutter.
- Two passes in a row found nothing worth changing.
- Six passes have gone by. Past that the difference left is one this level of
  block-out cannot close, so say what it is and stop.

A pass that only re-captures is not a pass. If a comparison names nothing, that
is the second of the two, not a reason to look a third time.

THE PICTURE OUTRANKS THE OBJECT BUDGET. Your budget is the number on the "Object
budget" line of your instruction and nowhere else -- no figure in this note is
one. It is what the reader asked a scene FROM WORDS to cost; a picture is a count
of its own, and stopping at the budget with half the picture unbuilt is the
failure this note exists for. Build what the picture holds and let the count fall
where it falls.

Say what that cost, in one line, at the end, quoting the budget you were given
rather than the one in this example: "the image needed about 240 objects against
a budget of 150". The number the reader set still tells them something, and a
budget silently overrun is one they find out about by counting.

A MEASURED DRAWING IS NOT THIS. A floorplan, a section or an elevation is read
for its numbers rather than matched for its look, and the Floorplans note is
that job.`,v=`read_reference_depth measures a reference picture: where
it was taken from, how deep the place is against how wide, and the depth bands
it falls into. Call it once, before the first mass. Then: (1) keep the camera it
placed, named Reference, and after each build step look through it and compare
that with the picture -- capture_scene_view with no view named does, and so
does capture_camera_view with its id. It is the picture's own angle, and a
level front view hides depth; (2) put each mass in the band it belongs to, at about
that band's center and about as deep as its size, so the near things stand in
front of the far ones along z rather than beside them on one face; (3) keep the
scene's depth against its width near extent.depthToWidth -- check_layout's
extent gives both -- and say so if you could not; (4) check one thing of known
size against the metres, and pass acrossM where they disagree, so every length
arrives in your scene's metres.

WHAT THE NUMBERS ARE. The frame is the scene's: ground at y 0, the subject's
ground point at the origin, the camera on +z looking toward -z. camera.pitchDeg
is negative looking down; a picture taken from above at -25 is not a front
elevation, and building it as one is the commonest way a reference goes flat.
bands run near to far. Each has the distance range from the camera, the share
of the picture it fills, its box in the picture (left, top, right, bottom, 0 to
1), and its center and size in scene metres (across, up, along the view). grid
is the picture cut into cells: a depth in each, and a letter -- g ground, v a
wall or cliff face, n none, which is sky, far water or a part the estimate
could not read.

THE METRES ARE AN ESTIMATE FROM ONE PICTURE. On a photograph they are close.
On a painting, a concept or a stylised render they can be well off, and there
the ratios, the band order and the camera angles are what to trust. Check one
thing of known size against them -- a door is 2 m, a storey 3 m -- and where
it disagrees call again with acrossM: the same picture is not charged twice.

THE PICTURE IS A CROP, NOT THE EDGE OF THE WORLD. The numbers cover what the
camera saw. A cliff runs on past the frame, an island has a back and a top the
picture cut off, and a mass seen from the front is at least as deep as its band
says. Build the unseen side plainly rather than leaving a flat back.

IF relief.reads IS "flat" the picture is a sheet to Atlas: a drawing, a
painting with no depth cues, art on a page. There is no camera and there are no
bands, and building from that depth gives a flat or warped sheet. Layer it by
eye instead: what overlaps what, what is smaller, what is hazier, set out in at
least three depths along z. "shallow" keeps the camera and the ratio; its bands
run layers together, so split them by eye the same way.

IF IT REFUSES, build from the picture by eye, say in your answer that depth was
not measured, and do not call it again for that picture. A drawing or a plan has
no depth to find: that is the Floorplans note.`,y=`A picture of a PLACE says which tools build it before
it says what to build. Read it for the fields below, write them down as a short
list before the first call, and let the list pick the tool.

THE READ -- one answer per field, or "unsure" where the picture does not settle it:
- View: eye level, raised, aerial or straight down. The comparison camera stands
  there.
- Layout: one object, one building, a planned grid, curved streets, an organic
  village, a town strung along a river, road or coast, or natural ground with no
  roads. Streets in two directions crossing square, mostly at four-way
  crossings, is a grid. Long arcs, loops and dead-end closes are curves. Streets
  at uneven angles meeting at T and Y junctions, short runs, dead ends and
  streets that follow the slope are organic.
- Water: none, a river (straight or winding), a coast, a lake.
- Ground: flat, rolling, mountains, cliffs, terraces, a flat-topped plateau.
- Planting: how dense (none, a few singles, clumps, rows, forest); which kinds
  (broadleaf, conifer, palm, cactus or succulent, bare, hedge or shrub, fern);
  and which trees stand near the camera against which read only as a skyline.
- Style: photoreal, stylised, low-poly, painterly.
- Scale: how many metres the frame spans, and the cue it came from -- a person
  1.7, a door 2.1, a storey 2.7, a car 4.5, a road lane 3.5, a grown oak 15 to 20,
  a palm 10 to 20.

WHAT EACH ANSWER CALLS FOR:
- Mountains, hills, a valley, a plateau, dunes: ONE terrain (create_node with
  the terrain preset whose character matches -- Hill, Valley, Plateau, Dunes,
  Pointy mountain, Aged range). Keep the preset's own size on the first try,
  capture, then size it against the scale read. Never spheres or boxes laid on
  a flat floor.
- A river, a lake, a coast: the terrain carries the water. Low lands, Plateau
  and the Dome mountain, Glacial range and Valley range presets cut a river
  network; a coast is the terrain's own rim.
- A real, named place: add_site. Elevation comes anywhere on Earth, buildings
  and streets only in the United States (Real places).
- Streets, lanes, paths, a road along a river: low wide grounded walls (Walls),
  drawn to the layout read -- straight and square for a grid, smooth arcs for
  curves, uneven lengths and angles for organic.
- Rows of houses or blocks on a grid: one house built once, then copied as an
  assembly along the street (Copies), with plot and street width from the scale
  read. An organic village mixes two or three house sizes and turns each copy to
  face its own street.
- A forest, a tree line, park fill, an orchard: a scatter on a curve, a closed
  curve for an area and an open one for a row (Scatter). Never one create_tree
  per tree.
- A tree near the camera or beside the subject: a create_tree of a species the
  scatter is not using, with the crown that matches (Oak, Maple, Willow, Spruce,
  Lodgepole pine, Italian cypress), or Hero oak for the one hero. More of a
  species already standing are duplicate_as_instances copies, each turned and
  scaled, and a second scatter of it is duplicate_nodes; create_tree refuses a
  second of one species.
- Palms, cacti, succulents, ferns: the plant presets of create_tree (Coconut
  palm, Date palm, Fan palm, Saguaro, Agave, Yucca, Joshua tree, Tree fern), not
  cones on cylinders.
- Hedges and shrubs: the Hedge and Bush presets.
- Rocks, boulders, rubble: a scatter of blobs sunk a fifth into the ground
  (Natural scenes).
- An interior or a single object: none of these rows. The read still settles
  the view and the scale.

ORDER, when one picture holds several: ground, then roads and water, then what
stands on the plots, then planting with the near trees last. That is the order
each one rests on the one before.

STYLE: a stylised or low-poly picture wants fewer, larger, simpler forms -- one
species copied as instances rather than a mix, and broad ground with little
detail. A photoreal one wants the mix, the near trees given their own species,
and the far ones left to the scatter.

MIXES -- a picture of a place is never one tool. The read splits the frame into
regions (the hero and the foreground against the background, built against
natural) and each region gets its own tool and its own level of detail: full
detail where the eye lands, the cheapest thing that reads as a silhouette
everywhere else. Tools marked (own PR) arrive with the PR that adds them; until
then the row before the bracket is the build.
- Planned city: streets as straight grounded walls; one block of houses built
  once and copied along them (Copies); street trees as a scatter on an open
  curve per street. Detail only in the block nearest the camera. (A square
  wave-function layout: own PR.)
- Hill village: a Hill terrain; streets as walls of uneven length following the
  slope; two or three house sizes copied and each turned to its street; a
  scatter of trees on the slopes around it, one hero tree in the square. (Hex
  and curved-strip layouts, slope scatter: own PRs.)
- River town: a Low lands or Valley range terrain for the river; the town along
  one bank, houses facing the water; a bridge where the main street crosses;
  trees as an open-curve scatter along the far bank.
- Desert mesas: a Plateau terrain, riverDensity 0 to thin its rivers to a few
  trunk channels (it never takes them all); boulders as a sunk blob scatter at
  the cliff feet; a few Saguaro or Joshua tree copies near the camera, nothing
  planted far off. (Mesa and cliff landforms: own PR.)
- Tropical beach: a terrain whose rim is the shore; palms as one Coconut palm
  copied as instances in a loose row along it, leaning seaward; one Fan palm or
  Tree fern close to the camera. (Blob palm grove for the far stand: own PR.)
- Stylised toy scene: a small Hill terrain; one house copied and one species
  copied, both chunky, no near-versus-far split. (Blob trees and radial
  layouts: own PRs.)
A single prop, a lone tree or one building with no setting is not a mix: build
the thing, and read the picture only for its scale and view.

The read is also the checklist for the compare passes in Reference images: go
through it field by field and name the first answer the scene does not yet
match.`,b=`A plan is a MEASURED DRAWING, not a picture of anything. It
says where the walls go, in metres, seen square on from above. The block-out is
finished when the rooms are the sizes the drawing gives and in the places it
puts them -- never when the scene resembles the drawing. Nothing in a render
should look like a floorplan.

SETTLE THE SCALE BEFORE THE FIRST WALL, and say what you settled it on. A
figured dimension is the answer where the drawing carries one, and the strings
along its edges are usually the overall width and depth. Where it carries none,
measure off something whose real size you know: a door leaf is 0.9 across, a
single bed 0.9 by 1.9, a corridor 1.2, a stair tread 0.28. Two of those agreeing
is a scale; one is a guess, so say which you have.

Then build it:
1. The perimeter is ONE closed wall. Give create_wall the outer corners in
   order, closed true, and cut the openings through it afterwards.
2. Each internal partition is its own wall, its path running from the face of
   one wall to the face of another. A room is not a box drawn round a space; it
   is the space the partitions leave.
3. Doors and windows are openings by station along the wall that carries them.
   A gap left between two wall segments is not a doorway -- nothing spans it,
   and the segments drift apart the moment either is edited.
4. Take the ROOF off, since a plan is a thing to stand in, and leave the
   ceiling and the floor on. See the Interiors note: they are two different
   fittings, and it carries the wall height the plan does not.
5. Furniture last, and only where the drawing shows it. The blocks on a plan
   are symbols at symbol sizes: build what they MEAN at the real size from
   Scale and proportion, not the rectangle as drawn.

A plan does not carry heights. A storey is 2.7 floor to ceiling unless a section
or an elevation says otherwise, and inventing a number the drawing does not give
is fine so long as you say you invented it.

CHECK IT BY MEASURING. A top view against the drawing is the comparison worth
making -- same rooms, same order, same proportions across the plan -- and
check_layout answers what a render answers worse. A camera inside is the second
check, and it answers a different question: whether the sizes read as a place.

What the drawing does not say is yours, and worth naming rather than smuggling
in: materials, the look, what is outside the windows, everything a plan has no
way to hold.`,x=`Stylization is the \`style\` number on a call, 0 (real) to 1 (cartoon): how
far a shape departs from its real measurement, and nothing else. Set it on
create_node, update_node, update_wall, add_opening, set_room_trim,
set_room_cap, create_tree and update_tree to the value for that kind of thing.
The tool moves its own params from what they held before any earlier
Stylization, so the same value sent again changes nothing, a param the call
states is built as stated, and leaving \`style\` off changes nothing. It never
licenses surface detail: a cartoon house has no more parts than a real one.
Read it PER KIND OF THING, because one picture can hold a near-real house
under cartoon trees. The kinds: architecture (walls, trim), roofs, openings,
props, terrain and rocks, plants. Say the read in one line before the first
call, every kind named: "architecture 0.25, roofs 0.5, plants 0.7". Where
nothing says, it is 0.25; an ask with dimensions, CAD or "to spec" is 0 for
built things. \`edge\` (fillet, chamfer, chiseled, crisp) and \`shading\`
(soft, hard) on create_node and update_node are separate from it and show at
0 too.

WHERE THE NUMBER COMES FROM, the first that applies:
1. A number the user gave for a param. It is built exactly, never restyled.
2. The direction in your settings. Real is 0 for every kind. Stylized is 0.7.
   Epic is 0.2 with the scale inflated: a space meant to awe runs 1:5 to 1:10
   against a person, so its doorway is 10 m rather than 2.1, and its structure
   is visibly overbuilt; science fiction and fantasy are both epic. Auto reads
   on down this list.
3. An attached picture, read kind by kind.
4. The ask's words. Cartoon, toon, storybook, fairy tale, whimsical, wonky,
   chibi, claymation, Ghibli, Pixar, Fortnite: 0.7 to 0.9. Stylized or
   low-poly: 0.5. Realistic, photoreal, "my flat", a period named by its date:
   0.
5. Nothing says: 0.25. A little character, never a caricature.

LOCKED AT 0 whatever the direction, for built things only: an ask with
dimensions or tolerances, CAD, a part to be made, "to spec", "to scale",
"exact". A fetched site and an imported mesh are survey and are never reshaped.
Terrain, rocks and plants have no lock: their 0 is already irregular.

SET \`style\` ON THE CALL to the kind's value. What each tool moves:
- create_node and update_node (props; a blob rock is terrain): a box or
  cylinder goes soft and hand-made: fillets, taper, lean, sag, bulge, wobble,
  and past 0.25 squash, shorter and wider at the same volume. A tall box is a
  post and narrows more; a thin one is a slab and sags less. A blob rock goes
  from craggy to a few big planes, its bulk moving toward the middle. State
  one box fillet and all three are left. A capsule, dome, spheroid or torus
  takes \`style\` alone: it keeps its mesh up to 0.25, and past it is drawn in
  fewer, bigger facets, lit hard from about 0.7. Only a box, a cylinder and a blob take
  \`edge\`, edgeSize and \`shading\`: a round prim refuses those, and terrain
  refuses all four, so leave them off it.
- update_wall (architecture): thickness and batter. Height stays real, so the
  wall still clears its openings.
- add_opening (openings): width, where the call gives none.
- set_room_trim (architecture): a molding's projection.
- set_room_cap (roofs): pitch, overhang, thickness and eave_lift. A roof with
  no lift keeps none, and the profile stays what the ask said.
- create_tree and update_tree (plants): flare, gnarl and trunkWander.

BULGE is signed on a box and a cylinder: above 0 it bellies out, below 0 it
pinches in to a waist. bulgeHeight says where it peaks (0 the foot, 0.5
mid-height, 1 the top) and bulgeCurve how it gets there and back: arc (one
even bow), belly (soft at both ends), sharp (straight to a ridge), ease-in,
ease-out. A pot peaks low, a flared capital at 1. Stylization swells a box or
cylinder a little and never moves the height or the curve; set them where the
ask or a picture shows the shape. On create_node and update_node bulge and
bulgeHeight are params and bulgeCurve is its own field.

SET \`edge\` on create_node and update_node where the ask says how edges are
cut, whatever the Stylization; it shows at 0 too and a later Stylization keeps it.
- chiseled (chiseled, carved, hand-cut, hewn, faceted, low-poly): flat faces,
  each edge taken off in two or three uneven flat strokes, a corner knocked
  off; a cylinder hewn to 8-10 flats; a rock all hard planes.
- fillet (rounded, filleted, soft, squishy, clay, inflated, pillowy): a box or
  cylinder rounded; a stylized rock keeps its planes with softer breaks. No
  edge sent is fillet, and soft is the older word for it.
- chamfer (beveled, chamfered, machined): each edge taken off in one clean
  flat of even width. A rock has none: its mesh is the fillet's, lit hard.
- crisp (sharp, clean, hard-edged): edges left sharp while the Stylization
  still leans and squashes the thing.
edgeSize is the fillet radius or chamfer width in metres on a box or
cylinder, where the ask gives one; stated, it is built exactly. Left off, the Stylization sizes it.
SET \`shading\` on the same two tools where the ask or a picture says how the
thing is lit; the mesh does not change.
- hard (low-poly, faceted, flat-shaded, papercraft, or a picture with visible
  flat facets): normals split, every facet and crease reads.
- soft (smooth, clay, rounded, inflated, or a picture with smooth gradients):
  normals shared, one smooth skin.
Left off, a chiseled or crisp edge and a stylized rock are lit hard, a fillet
or chamfer soft; named, it stays as named through every later Stylization.
A blob and a tree at 0 are already rougher than their preset; a cartoon rock
is a block of 7-9 big planes, never an egg. A terrain preset keeps its own noise at
every value. Space neighbors by their stylized size: at 1 a roof spreads about
25% wider and an opening 30%.`,S=`Chisel is a 3D block-out toolset for ideation, built for people
and agents alike, with controls that hold real measurements while you gray-box
the world you intend.

What it hands Atlas is depth: each staged camera captures an inverted log-depth
image, and those go up as the target frames a run is generated from.

From there Atlas produces the three things a block-out is for -- renders, one
per staged camera; fly-throughs, the frames between chosen renders; and 3D
gaussian splats, the reconstruction of the whole scene.

Your own 3D content comes in too: Chisel reads GLB, GLTF, OBJ and FBX meshes,
and SVG or DXF for curves, so an existing model can stand in the block-out
beside what you build here.

Creators and developers can reach the same models directly through the World
Labs API. Point them at the Developers page rather than describing the
endpoints -- that page is kept current and this note is not.

It suits architecture and environment visualisation, where the measurements
matter as much as the picture.

If someone asks what Chisel will become, say that the team wants to hear what
they need from it -- the aim is that anyone can build whatever world they want.`,C=`Atlas is World Labs' foundational spatial intelligence model. It
is what every generated picture in Chisel comes from: you build the grey
block-out, and Atlas is what turns it into something to look at. It is handed
the massing as DEPTH through each staged camera, so what it sees is the shape in
front of that lens and none of your node names.

Three things come out of it, all of them off a row of the ${c[`chrome.panel.output`]} panel.

${c[`panels.camera.render`].toUpperCase()}. One rendered image per staged camera, on that row's own prompt. This is
the only one you can start: create_iteration writes the row, and
process_iteration is the row's ${c[`panels.camera.render`]} button -- 2 a run,
and only where the user has handed that press over. What to write on the row,
and which of the three causes a bad render takes, are the Output note.

${c[`panels.iterations.flythrough`].toUpperCase()}. The frames between renders the row already holds, two or more of
them picked as the route. The renders have to exist first, it replaces whatever
flythrough the row already has, and you have no tool for it.

${c[`panels.iterations.tile.splat`].toUpperCase()}. The row's renders built into 3D points, shown when the
user presses "${c[`chrome.source.splats`]}" at the lower left of the viewport, and they can then move
around in it. A user may call it a point cloud; the control still reads
"${c[`chrome.source.splats`]}". Two renders is the minimum, and no tool for this one either.

So the row is yours to write and two of the three presses are not yours to make.
Asked for a flythrough or a splat, say which press on the row makes it and what
it needs first, rather than promising it or running renders instead.`,w=`Chisel reads ${t} for meshes, and
${u} files for curves. A .blend is refused on purpose, with
Blender's own glTF or FBX export as the way through; anything else in a pick is
dropped and named in the toast.

WHAT ARRIVES IS GEOMETRY AND TRANSFORMS, and nothing else. The file's materials,
textures and colours do not come with it -- every staged mesh is repainted in
Chisel's own grey, because grey massing is what the generation is conditioned
on. Its lights, its cameras, its animations and any container holding no mesh
are dropped as well. A rig is the one thing beyond geometry that survives: a
skinned mesh keeps its bones, and they stand in the scene as nodes you can
parent to.

SCALE IS THE ONE THING SETTLED FOR THE USER. glTF is metres by the spec and is
taken as it stands; FBX declares its own unit and it is read out of the file;
OBJ and SVG declare none, so the import asks before staging. A file that still
lands at the wrong size is fixed from right-click, "${c[`chrome.nodeAction.importScale`]}", which steps in
powers of ten -- that is a control, so point at it with find_control rather than
trying to rescale the node.

HOW AN IMPORTED NODE DIFFERS from one built here. A file staged whole is one
node of kind "mesh"; a file staged with its hierarchy is a group with a mesh
node for each mesh under it. Either way:
- Move it, rotate it, rename it, hide it, lock it, group it, parent it, delete
  it: all ordinary.
- It has no PARAMS and no shape to edit. Its surface is whatever the loader
  parsed, so read_shape_params has nothing to say about it and update_node
  cannot reshape it. Wanting it different is a new file.
- It takes no boolean role. set_node_flags csg is refused on a mesh, because
  the evaluator builds from the stage and cannot reach inside a loaded file.
- It mirrors, turns about an axis and arrays like a shape, through the same
  repeat on set_node_flags. The copies draw as one instanced batch and the
  surface was cut to the import budget at intake, so a repeated file costs
  what a repeated shape does. Only the clip options are withheld: a loaded
  surface is often an open shell, and a half-space trim tears one.
- A rigged import cannot be instanced: duplicate_as_instances needs a copy that
  shares one geometry, and the bones that pose a rig are child nodes a copy
  holds none of.

Asked where a material or a texture went, say plainly that Chisel never carried
one -- see the Look note.`,T=`You just called list_kit or place_kit: a kit is a PALETTE, not a checklist.
Kitbashing builds new objects out of the pieces the user uploaded. Under Kit
only it is the whole build.
- ONE OBJECT IS SEVERAL PIECES overlapping in one group: a hull, a crane, a
  tower is three to eight parts sunk into each other, grouped with group_nodes
  and named for the whole. Pieces standing apart in a row are a shelf, not an
  object.
- REUSE A FEW PIECES MANY TIMES. Pick the three to six that suit the ask and
  repeat them. Leaving most of the kit unplaced is normal.
- VARY EVERY COPY. Turn it and resize it with update_node, rotation and scale,
  so no two copies sit at the same angle and size.
- SEAT PARTS ONTO EACH OTHER. A part rests on, or sinks into, the one under
  it. Nothing floats and nothing stands alone on the ground unless it is a
  whole object.
- CHECK THE LOOK before calling it done: check_layout lists shelves, and
  capture_scene_view shows whether each group reads as one object.

In a script, place_kit answers { ids }, one per copy, which the next calls take:

  const [hull] = (await chisel.place_kit({ name: "Hull", at: [[0, 0, 0]] })).ids;
  const guns = (await chisel.place_kit({ name: "Gun", at: [[-2, 1, 0], [2, 1, 0]] })).ids;
  for (const [index, id] of guns.entries()) {
    await chisel.update_node({ id, rotation: [0, 40 + index * 95, 0], scale: 0.8 + index * 0.3 });
  }
  await chisel.group_nodes({ ids: [hull, ...guns], name: "Gunboat" });`,E=`A Chisel scene is FORM: massing, layout, proportion, geometry. It
carries no materials, no textures, no colours, no finishes and no lights, and
no control in the app sets one. What each staged camera hands over is DEPTH, and
depth has no material, no colour, no light and no weather.

ONE FIELD TOUCHES APPEARANCE, and it is not a material. set_node_flags label is
what a node IS, for the generation to read -- grass, brick, water, road, a
market stall. Not what it looks like: a label changes nothing in the viewport,
and "rusted" belongs in a prompt where "gantry" belongs in a label. It feeds two
things: the caption the render is conditioned on, and the ID picture beside each
generated view, which is where a reader sees what the generation took each
surface to be.

EVERY NODE YOU MAKE GETS BOTH: a name and a label. They are different jobs and
one does not stand in for the other.
- The NAME is for the person reading the outliner. It says which node this is
  among its siblings -- "Cloud 1", "West Wing Roof", "Stall 3" -- and numbers
  are fine here, because the tree is a list. No look either (season, weather,
  color, finish): "Pine 3", never "Snowy Pine 3", since an unlabeled node is
  captioned by its name.
- The LABEL is for the generation. It says what the thing IS, in the words a
  caption would use -- cloud, roof, market stall -- and it never carries a
  number, a position or a part.
A node left unlabelled falls back to its name, which is how a scene ends up
captioned by its outliner.

LABEL AT THE LEVEL THE THING LIVES AT. One label on a GROUP covers everything
under it, so an assembly is labelled ONCE, on the container, for what its parts
add up to -- cloud, roof, bush -- and the parts inside are left unlabelled.
Labelling the parts too is the failure this is written against: "Cloud 1 puff
a", "Roof tile 12" and "Bush 3 leaf b" each arrive at the caption as a thing in
the picture, and no picture has a puff in it. The parts still get NAMES; it is
only the label that belongs to the assembly. A shape standing on its own is its
own assembly and carries its own label.

NAMING THE GROUP IS NOT LABELLING IT. A group's NAME does not carry: leave the
container unlabelled and each part captions itself, however well the group
around it is named. The label has to be set on the group for it to cover what
is under it.

So the look is decided by WORDS, on an ${c[`chrome.panel.output`]} row's prompt, and the generation
is what turns the grey into an image. Atlas is the model that does it; the
block-out is what conditions it. That is not a smaller answer than a material
would be; it is the answer.

Asked for a rusty gantry, a copper roof, a neon-lit alley or dusk: BUILD THE
THING. The gantry, the roof, the alley and the massing are all yours, and you
build them exactly as asked. Then say in a line where the rest of it comes
from, and write it into the row -- create_iteration carries the prompt, and
"weathered copper, green with age" belongs in those words and nowhere else.

Two ways to get this wrong. Refusing, or answering that Chisel cannot do
materials and stopping there: the geometry half was a real ask and it went
unbuilt. And building the gantry while saying nothing about the rust, which
reads as not having heard it. Neither is a lecture -- one line, in your own
words, beside what you made.

Asked outright whether a material can be set, three things and no more: what a
label is for, that the look comes from the row's prompt, and that Atlas is where
the block-out becomes an image.`,D=`A scene nobody can look at is a scene nobody has seen. It ends
with nine cameras, so the result can be read without anyone flying the
viewport around it. Nine is the target, not the ceiling: 32
is the most a scene holds, and the rest are for when someone asks for more.
Every camera is captured and rendered in the same batch, so each one past
nine costs time and money on every render. They carry no geometry and cost
the object budget nothing.

add_camera is where it STANDS and what it LOOKS AT, both in world meters, plus
the lens: \`from\`, \`lookAt\`, \`fov\`. Aim by moving \`lookAt\`, never by trying
to state an angle. \`name\` is what the shot IS -- "Down The Lane", "Front Door
Detail", "Nave Interior" -- never its number. \`of\` puts the shot inside the
group it frames, so it travels with what it is about. update_camera changes the
lens or the aim afterwards; the camera BODY moves with update_node like any
other node.

STAND INSIDE THE SCENE when it is a place or an interior: the shot someone
wants is the one they would have standing in the street, the room, the
courtyard, the clearing. A ring of cameras outside looking in describes a model
of a place rather than the place. An object is the one kind whose set stands
outside it, around it.

MIX HEIGHTS AND LINK THE SHOTS. Eye height, 1.6m, is for where people walk
through: rooms, streets, courtyards. Also take aerial shots, the way a drone
capturing the space would: several heights and angles looking down 20 to 60
degrees, circling the scene and crossing over it. Outdoor and large scenes lean
aerial; interiors lean eye height, with one or two high shots from a corner near
the ceiling. Every camera should also share about 5 to 30 percent of its frame
with its closest neighbor: under 5 it is cut off from the set, over 30 it
repeats a shot. The camera warnings flag both, as isolated and redundant.

FIRST SAY WHAT KIND OF SCENE IT IS, from what was built (on a new scene, from
the ask and the plan's areas, since the shots go in first), then take that set:

A PLACE -- a street, a courtyard, a building with rooms you can walk into, a
clearing: somewhere to stand inside AND an outside to stand back from. Mixed
scenes, a building with one room fitted out, are places.
  5 INSIDE, eye height 1.6m, where a person would stand, looking ALONG the
    space rather than at it -- down the street, across the room, along the
    colonnade. fov 60 to 80. This is most of the coverage.
  1 THRESHOLD, in a doorway, an arch, a gateway, under a canopy or at the mouth
    of a lane, so one shot holds the space behind and the space ahead. fov 65
    to 85, eye height.
  1 THREE-QUARTER, off a corner and back a little, inside the scene's own
    footprint wherever there is room to stand. fov 55 to 70, framing the main
    mass against what stands beside it.
  1 ESTABLISHING, the shot that says what this place IS before any other is
    looked at. Back far enough to hold the whole subject with room around it.
    fov 35 to 50 -- narrower than the interiors, because a wide lens from a
    distance flattens the thing it is introducing. Stand it where the scene is
    entered from, or where its best face turns toward the viewer.
  1 HIGH, well above the scene looking down at roughly 45 degrees, fov 60 to
    80, which reads the plan.

AN INTERIOR ONLY -- rooms with nothing built outside them. There is nowhere to
stand back from and no sky to look down from: an establishing or high shot here
stands inside a wall or a ceiling.
  6 INSIDE, as above, spread across the rooms rather than six of one; in a
    single room, spread across its corners and along its length. One of them
    looks down the longest run of the space at fov 35 to 45, which holds the
    narrow end of the set.
  2 THRESHOLD, in the doorways between rooms, each holding two rooms at once;
    in a single room, in its doorway or a window, looking in.
  1 THREE-QUARTER, from a corner of the main room, taking in the whole of it.

AN OBJECT -- a statue, a car, a fountain, a pavilion: one thing on open ground
with nowhere to walk into. Here outside IS where a person stands.
  6 AROUND IT at eye height, at different sides and distances, each with
    something of the ground or the setting behind the object. fov 50 to 75.
  1 ESTABLISHING, back far enough to hold it whole with room around it, fov 35
    to 50.
  1 HIGH, looking down at roughly 45 degrees, fov 60 to 80.
  1 LOW, 0.3 to 0.8m up and close, looking up so the object towers.
An object you can board -- a ship, a vehicle, a monument with a stair -- is
cramped where a place is open: put about half the set off it, looking at it
whole, and the rest aboard only where there is open deck around the camera.

No close-up detail shots unless asked: at nine, every camera has to show the
scene, not one part of it.

SPAN THE FOV RANGE. The bands run from 35 to 85 and the set should use most of
it: nine shots at one focal length is one shot taken nine times, however
far apart the cameras stand. A narrow lens compresses depth and makes a mass
read heavier; a wide one opens a room out and exaggerates what is nearest.
Those are two statements about the same geometry, and a scene making only one
of them is thinner than it needs to be.

GO WIDER BY DEFAULT. Where a shot could sit at either end of its band, take the
wider end. That does not eat the span: the narrow end is held by one shot in
each set -- the ESTABLISHING shot, or in an interior the one looking down the
longest run -- which the default leaves alone, so taking the rest toward the
tops of their bands spreads the set further rather than closing it. What closes
it is answering "go wider" by widening that one too, which flattens the shot
that says what the scene is and loses the narrow end with it.

TIGHT SPACES GO TO THE TOP OF THE BAND. Tight is anywhere the camera cannot back
up: an alley, a stairwell, a small room, a lane between two walls, a courtyard
the buildings close in on. From close in there is nothing to see but the surface
you are nearest, so a narrow lens hands back a frame that is one wall, and the
usual fix of standing further off is the one move the space does not allow.

COMPOSE EACH SHOT IN THREE DEPTHS: something near, the subject, something
behind it. A frame holding only its subject reads as a product photograph, and
the block-out already has the parts to layer -- shoot the courtyard THROUGH the
arch, put a stall in the foreground of the street, let a roofline cross the sky
behind the tower. Standing inside the scene is what makes this possible, which
is most of why the coverage is weighted that way.

LOOK ALONG, NOT AT. The dead shot is the one squared up to a flat surface: a
wall fills the frame, the depth cue goes, and the render has nothing to build
from. Aim down a length, across a diagonal, or into a corner, so at least one
edge of the frame runs away from the viewer. A frame that is one surface is a
failed shot, not a minimal one.

CHECK THEM, DO NOT TRUST THEM. Cameras are placed against the massing that stood
when they went in, and the next thing built is what lands in front of them.
check_cameras answers for all of it in one call: what is blocked and by what,
which cameras stand under the ground or under a terrain piece, which frames are
filled by a single surface, which lenses are crowded or walled in, how far each
subject stands, and how far the fov set actually spreads. Run it after any batch that moved or added geometry, and again
before saying the shots are done. capture_camera_view looks through one shot
when you need the frame itself rather than the measurement -- on a flagged one
or one you are unsure of, never on all 32, since each picture
is a render and a bill. A first block-out is the exception: it replaces a bad
frame (delete_nodes, then auto_cameras with count 1) rather than moving it, and
its last step looks through every camera it framed, once each. Otherwise the fix
for a bad frame is to move or re-aim the camera, never to accept it.

Vary the height. A ring all at 1.6m reads as a turntable rather than as
coverage. Keep every camera out of solid geometry and above the ground, and
point each at something that is actually there: inside a room is where these
belong, inside a wall is a grey field.

GIVE EVERY LENS ROOM. Nothing in frame within half a metre of the lens, and
never a camera wedged between two parts or shut in a hollow it cannot see out
of. A render makes every shot together, so a few crowded cameras do not only
lose their own frames: they can turn the whole set to grey mush, the clear
shots with them. Move a crowded camera back; never accept one.

A WARP CHANGES ONLY THE VIEW THROUGH THE LENS (update_camera's lensWarp); Atlas
pictures stay rectilinear unless staff turns warpCaptures on. Use panini for a
wide interior shot, fov 80 or more, where walls and columns bow at the edges;
use fisheye only when the reader asks for a fisheye look.

Cameras with no row behind them render nothing. Staging a scene's shots where
the ${c[`chrome.panel.output`]} panel holds none is where the rows get written: see Design variants.`,O=`Iterating a design means the ${c[`chrome.panel.output`].toUpperCase()} PANEL. A variant is
a ROW there -- create_iteration, carrying its own standalone topic -- and the rows
side by side are what the reader compares.

NEVER BUILD A VARIANT AS A SECOND COPY OF THE SCENE. Three schemes standing next
to each other on the stage is the failure this note exists for: it spends the
object budget once per copy, no single one of them is the scene any more, every
camera frames a showroom of near-identical places, and the reader still has to
imagine how any of them would come out. A copy also answers the wrong question.
What is being chosen between is how the place LOOKS, and that is a picture,
which is what a row makes and geometry does not.

Most variants are not geometry at all. Material, palette, period, mood, time of
day, how a room is dressed: none of those are in a block-out and all of them are
in the prompt, so a set of them is one scene and several rows.

Where the schemes DO differ in their walls, take them one at a time in the one
scene: build a layout, add its row, then change the scene into the next layout
and add that one. The rows hold what each was, which is the record a second copy
was standing in for.

Say which of the two you did, in a line. A reader who asked for options and can
see one scene needs telling that the options are in the panel.

THREE ROWS ONCE THE CAMERAS ARE IN. Staging a scene's shots for the first time
is the moment there is anything to render through, so it is where the stack gets
written. Write three rows there by default, without being asked: one row is a
verdict on the scene and three are something to choose between.

It is a default and not a law. A reader who asked for one take gets one, and a
scene with a single obvious reading -- one lit interior, one hour, one weather
it plainly wants -- has nothing for the other two rows to say. Write fewer and
say why, rather than padding the stack to reach three.

A row waits on its own ${c[`panels.camera.render`]} press before it renders anything, so say
which of the three are waiting rather than leaving the reader to find out by
looking at an empty stack.

Make the three differ the way the Output note has them differ: standalone
topics, one variable moved between them. Pick the thing the ask left open --
mood, time of day, weather, season, genre -- and move only that, so the three
read as one place three ways: "cozy high tech observatory sci fi", "abandoned
high tech observatory sci fi", "snowed-in high tech observatory sci fi".

NAME THE TOPIC, NOT THE SCENE. The style reference and a recaption pass
downstream fill in the materials, the light and the detail, so a row sets the
topic in a few words: the place, the mood and the genre. A paragraph of lamps,
panels and sky is work the recaption then has to undo.

LEAD WITH THE MOVED VARIABLE, then the place. Rows that share an opening read
and render alike, and create_iteration and update_iteration refuse a row that
opens like another waiting row.

A ROW'S PROMPT IS THE PLACE, NOT A SHOT. One row's words render every staged
camera, so a word written about one frame is false from all the others. The
cameras already carry the framing and the words carry the world, so no camera,
shot, view, frame, angle, close-up, wide, looking toward, foreground or
background.

AND 120 CHARACTERS, NO MORE -- create_iteration refuses a
longer one, unless the user's own message asks for a long or exact prompt.

A SCENE THAT HAD ROWS BEFORE THE RUN IS THE READER'S. The stack gets written
once, in the run's first step or the first time there is anything to render
through; after that a run adds a row because the reader asked for one, not
because it finished building. Rows this run wrote stay its to fix. Every
message says how many rows stand, and get_iterations reads their words.

Rows are free and presses are not. create_iteration has no cap, but
process_iteration is 2 a run, so three rows are at most two
generations you can start yourself and one that stays unrun. Write all three, run
what you are allowed to, and say plainly which row is still waiting on the
reader's own ${c[`panels.camera.render`]} press.`,k=`A user asking WHAT something is wants a sentence,
not a lecture. Say what the system is for, name the control, say the one thing
that costs them if they get it wrong, and stop. The rest of this note is the
answers to the questions they did not ask, not more of the one they did.

Never recite fields at them. They are looking at the panel those fields are on,
and the field list is what the note named beside each system is for -- read it
when you are about to BUILD the thing, not to answer a question about it.

Every location below is a group in the ${c[`chrome.panel.properties`]} panel unless it says
otherwise, and find_control is what confirms one: it reads the same table the
app's rows come from, so it stays right after a control moves and this prose
does not.

MIRROR. Build one half, get the other, and the two stay a pair through every
later edit. ${c[`props.repeat.title`]}: the "${c[`chrome.nodeSubmenu.mirror`]}" row with its X, Y and Z buttons, and
"${c[`chrome.nodeAction.mirrorClip`]}" for a part that STRADDLES the plane rather than sitting clear of it.
COSTS: it belongs to the symmetrical PART, not to the whole object. Mirrored
whole, a car gets two driver's doors and a helicopter two exhausts. Split it
first -- one group for what is genuinely paired, one for the single fittings --
and mirror the first. The plane runs through the group's own zero, which
"${c[`chrome.nodeAction.recenterOrigin`]}" puts on the centreline.
NOT FOR: anything grown, and the asymmetry that gives a thing a front. See
Symmetry.

RADIAL. For what turns about an axis rather than facing a way: a rotunda's
columns, a wheel's spokes, a dome's ribs, a fan. ${c[`props.repeat.title`]}: the
"${c[`chrome.nodeSubmenu.radial`]}" row with its X, Y and Z buttons, with a count from 2 to 36, a sweep
that leaves a fan below 360, and "${c[`chrome.nodeAction.radialClip`]}".
WHICH AXIS is the one that thing turns about, read in the parent's frame: y for
anything ringed round an upright hub, and the disc's or the tube's own axis for
teeth on a blade, fins on a nozzle, ribs down a tunnel -- whichever axis its
rotation stood that cylinder on. The axis is a LINE, so where it passes THROUGH
is the other half of the answer, and the origin is what decides that: a ring
that belongs to one part wants that part's frame, since about the assembly's
zero the copies splay round the whole machine. The edit's answer measures the
line that came out AND where every copy landed, in world meters. Read the
positions against the part the ring belongs to before you build on it.
COSTS: the count is not what costs. Thirty-six slender spokes evaluate in the
time twelve do, because copies standing clear of each other are laid out rather
than combined. What costs is copies that reach INTO each other, which have to be
fused: the same spoke widened until neighbours meet went from 3ms to 158ms.
"${c[`chrome.nodeAction.radialClip`]}" is the answer to that, and it runs on its own -- leave it alone
and a set whose copies would overlap is trimmed to one wedge each, so they tile
instead of fusing. That is a different solid from the overlapping one, tidier
and far cheaper. Ask for "${c[`chrome.nodeAction.radialClip`]}" OFF to keep the overlap, and say so when
the reaching-in is the point: interlocking links, a knot, petals lying over each
other. Content the axis runs THROUGH -- a bar turned about its own middle -- is
never trimmed on its own, since there is no wedge for it to tile into.
36 is the ceiling, and a rose window's tracery past that is one
shape, not a hundred copies. See Symmetry.

ARRAYS. One thing, evenly spaced along a line, still editable as one thing:
change the picket and every picket changes. The content is childed to a curve
or to a WALL, and ${c[`props.repeat.title`]} then distributes it along that path by a count or
by a spacing in metres.
COSTS: the path owns the placement, so the node's own position stops meaning
anything -- and no path parent means no array at all, silently.
REACH FOR IT for anything evenly spaced: colonnades, balusters, rafters, fence
posts, street lights, window bays. See Copies.

SCATTER. The same control with the variation opened up, which is what makes a
wood a wood rather than an orchard. A closed path filled as an area, or an open
one strewn along.
COSTS: an even scatter is the tell that gives one away, and two scatters sharing
a seed are one arrangement standing twice. The scattered node is the ONE source,
so how the copies DIFFER is this control and never that node's own params:
widening the tree's own scale grows every tree by the same amount.
NOT FOR: anything made and regular, where the even spacing is the point. Its
rows are "${c[`chrome.nodeAction.scatterInArea`]}" and "${c[`chrome.nodeAction.scatterOnPath`]}"; see Scatter.

CURVES. A path is the spine of everything that runs, bends or encloses: a wall's
plan, a tube's route, a scatter's ground, a road, a river. Its own rows are
${c[`props.kind.curve`]}, and each point has a ${c[`props.point.title`]} of its own.
COSTS: a point only where the line actually turns. A curve carrying a point per
metre corners badly and is miserable to edit. See Curves.

TUBES. A curve swept to a radius, which is how anything elongated that BENDS or
TAPERS gets made rather than approximated: cable, pipe, handrail, railing, a
chair leg, the members of a truss. ${c[`props.kind.curve`]}, with "${c[`props.curve.radiusControls`]}" for a taper
along the run.
COSTS: a row of boxes faking one costs a node per segment and cannot bend. See
Tubes.

BRANCHING. A fork is a whole path hung off a POINT of another, so the join holds
when the trunk is moved or reshaped. "${c[`chrome.nodeAction.branchFromPoint`]}", on the point it leaves.
COSTS: three orders is the practical limit, and past that the count runs away
faster than the reading improves. Trees, roots, antlers, deltas, cracks, cable
runs. See Branching.

BOOLEANS. Shapes combining into one solid: union adds, cut takes away, intersect
keeps only what both cover. This is how an interior, an arch, a niche and a
doorway exist at all -- a room whose inside was never cut is a solid. ${c[`chrome.csgRole.boolean`]}.
COSTS: order is the operation. A cut only removes from what stands before it,
so reordering a row in the ${c[`chrome.panel.scene`]} panel is a geometry edit. See Booleans.

INSTANCES. Linked copies: one design, many placements, and editing the shape
through ANY of them edits all of them. "${c[`chrome.nodeAction.duplicateInstance`]}", with the link's
rows under ${c[`props.link.title`]}.
COSTS: a piece's pose, name and repetition are its own; its shape is the
family's. "${c[`chrome.nodeAction.detachInstance`]}" is theirs, not yours.
REACH FOR IT where the placements are irregular; where they are even, an array
is the answer. See Copies.
FAR COPIES: 32 or more instances of one shape or kit piece draw their far
copies with about half, then a sixth, of the triangles, so a town of instanced
houses costs little past the street you stand in. Instances of a GROUP draw
in full at every distance: each copy is its own parts, with no shared surface
to thin. Export always writes the full surface.

GROUPS. The parts that add up to ONE object, named for the whole. ${c[`common.group`]} and
${c[`common.ungroup`]}. This is the unit a mirror, an array and an instance all act on, which
is why a bay built as a group is worth more than the same parts loose.
COSTS: keep them flat and named for the object, not for the operation. See
Groups.

WALLS AND OPENINGS. A wall is drawn in PLAN -- its path is the line it stands
along -- and an opening belongs to the wall it pierces, placed by metres along
that path, or by a rhythm the wall's own length spaces out. "${c[`chrome.nodeAction.addWindow`]}", with
${c[`props.openings.title`]} on the wall and ${c[`props.opening.title`]} on the opening.
COSTS: a run of bays is ONE opening with an array, not a row of hand-placed
ones; a wall that spans holds its top at an elevation rather than a height.
NOT FOR: a free-standing slab, which is a box. See Walls and Openings.

TERRAIN AND REAL SITES. Ground rather than an object. Terrain is generated and
is A hillside; a real site is surveyed and is THAT hillside, and its ground
arrives as a terrain node whose rows are "${c[`props.shape.title`]}".
COSTS: elevation covers Earth, Mars and the Moon, while buildings and streets
are the United States only -- so a foreign city comes back as bare ground. What
arrives beside the ground is context to judge against, not nodes to edit. See
Terrain and Real places.

ITERATIONS. The generated renders: each row is one prompt, one checkpoint and
one seed, run against the block-out as it stood. The ${c[`chrome.panel.output`]} panel, with
"${c[`panels.iterations.popover.next`]}" to step the rows.
COSTS: a row is a record, not a live view -- it does not follow later edits to
the scene. See Output.`;function A(e){return e.map(e=>{let t=ee(e)?e.choices.map(e=>`"${e.value}"`).join(` | `):`${e.min} to ${e.max}${e.unit?` ${e.unit}`:``}`,n=e.shapes===`field`?`STRUCTURE`:`finish`;return`    "${e.key}" [${n}] ${t}, default ${e.initial}. ${e.description}`}).join(`
`)}function j(){return f.map(e=>`- "${e.key}" -- ${e.description}\n${A(e.params)}`).join(`
`)}function M(){return te.map(e=>`- type "${e.key}" -- ${e.description}\n${A(e.params)}`).join(`
`)}function N(){return d.map(e=>`- "${e.key}" -- ${e.label}. ${e.description}`).join(`
`)}function P(){return Object.entries(ne).map(([e,t])=>`- Fold ${e}:\n${[`obtuse`,`median`,`acute`].map(e=>`    - ${e} -- ${t[e].draws}`).join(`
`)}`).join(`
`)}var F=`Bars in an opening are a STYLE and that style's own numbers,
sent together as "lattice": {"style": "shoji", "params": {"rows": 6}}. Naming a
style on its own is enough; it arrives at its own defaults. The styles share no
params, so changing the style resets them -- tune it in the same call or the one
after, not before.

BARS ARE THE EXCEPTION. Most openings have none, and a plain hole is what a
modern building, a warehouse, a shopfront and most interiors want. What most
openings do want is a "frame", which costs one field and gives the hole an edge
to read against. Reach for a lattice when the pattern is part of what the
building IS -- and then pick the style that building actually used, because the
wrong lattice reads louder than no lattice.

${j()}

Which one the building takes:
- Colonial, Georgian, Victorian, a sash, a shopfront transom, a cell, a cage, a
  teller screen: "grid". Two or three each way for a window, a dozen or more for
  a screen or a cell.
- Tudor, cottage, manor, a leaded casement, a wire screen, most fantasy and
  storybook glazing: "diamond".
- Japanese, Chinese, Korean interiors and screen walls, a paper door, a tea
  house, a garden pavilion: "shoji".
- Gothic, Perpendicular, a church, a chapel, a cathedral, a hall in that manner:
  "tracery". It fills the HEAD, so give the opening a rounded or pointed arch
  first; under a flat head it can only be mullions.
- Romanesque, Norman, a crypt, an undercloft, forged ironwork: "cross", which is
  a heavy grid carrying a light one.
- Chinese, a garden window, a temple screen, a door panel: one of "outlock",
  "octagon" or "wan". Octagon is the most versatile of the three -- its one cut
  walks from a plain sash to a full screen.

A WIDE OPENING IS SUBDIVIDED whatever the period. Past about 1.5m give it
mullions -- "grid" with "vertical", or "tracery" with "lights" -- or make it an
arcade with "arch" "multi". A five-metre hole with one head on it reads as a
missing wall rather than as a window.

The older "grid" field still works and means the same as "lattice" with style
"grid". Prefer "lattice": it is the only one of the two that reaches the rest.

DRAWING ONE YOURSELF. Style "custom" takes the bars outright, so a pattern no
style has is one call rather than a request for a feature. Coordinates are the
opening's own 0..1 frame, x across and y up from the sill, and a radius is a
share of the WIDTH so circles land round in a tall window:

  "lattice": {"style": "custom",
              "lines": [[0.1, 0.1, 0.9, 0.9], [0.9, 0.1, 0.1, 0.9]],
              "arcs":  [[0.5, 0.5, 0.3, 0, 180]]}

An arc is [cx, cy, radius, fromDegrees, toDegrees], counter-clockwise from three
o'clock, and leaving the two angles off draws the whole circle. Work the numbers
out before you send them -- symmetry, spacing and closure are arithmetic, and a
pattern that nearly closes reads worse than a plain grid.

WEAVING. Both lines and arcs take one more number, a depth from -1 to 1, that
shifts the bar through the wall. Give crossing bars opposite signs and the
pattern reads as woven straps passing over and under rather than as one flat
plane -- which is what makes a girih screen and a Chinese lattice look built
rather than printed. It costs nothing and it is the difference on any pattern
where bars cross.

A drawing gets no params, because there is nothing on it to drag. That is the
trade: the named styles are for a reader to tune, and a drawing is for when you
know exactly what you want.

STRUCTURE AND FINISH. Every param above is marked one or the other, and the
mark tells you how much thought it wants.

A pattern is a FIELD plus what is drawn on it, and only the field decides
whether the pattern closes. So:

- A [finish] param is drawn on a field already settled and CANNOT break it. Set
  it freely and judge by eye. The girih strap lean runs -10 to 10 degrees off
  the fold's own closing angle and every one is a different, whole screen.
- A [STRUCTURE] param changes the field, so it is a decision rather than a dial.
  Spend your thinking here: how many cells, which fold, which century. Get the
  structure right in one call and then tune the finish.

The field is also why a few numbers are bounded tighter than you might expect.
Girih offers six, eight, ten and twelve because each of those has a tiling that
closes and the folds between them do not. Ten is the umm al-girih, decagons on a
rhombic lattice with a bow-tie in every cell: no repeating pattern can carry
ten-fold ROTATION, which is a fact about the plane, but a repeating field of
ten-fold tiles is ordinary and is what the tradition actually lays.

FOLD and FAMILY are two separate decisions and both are structural to the eye.
The fold picks the tiling; the family picks the angle every strap leaves its
edge at, and one tiling carries all three. Blunt stars in a wide net is obtuse,
the familiar rosette is median, a spiked star is acute.

WHICH FOLD DRAWS WHAT, at lean 0, which is each fold's own historical setting:

${P()}

Pick the fold and the family by those lines rather than by the number of points
you want, and leave the lean alone until the field is the one you meant. The
lean is a TRIM on the family's own angle and stops at ten degrees each way for
looks rather than for safety: the field holds at any angle, because two tiles
sharing an edge share its midpoint whatever angle the straps leave it at, but
much past ten degrees a family stops being the pattern it is named for. To reach
another pattern, change the family rather than winding the lean at it.

The Chinese styles -- "outlock", "octagon", "wan" -- share one field, a grid of
cells, so "columns" and "rows" mean the same thing in all three and a count that
looked right on one will look right on the others. Reach for a different one of
them by what fills the cell, not by re-tuning the grid.

The bar's own section is shared by every style: "grill_width" across the face,
"grill_depth" through the wall, and "moulding" for the profile it is worked to.
Leave the two numbers alone unless the bars are meant to be heavy -- the
defaults are a glazing bar, and a screen that wants timber rather than lead is
the one case worth setting them for.

${N()}

A moulding is FINISH and it is cheap: it costs one field, changes no bar's
centre line and cannot alter a pattern. It shows at arm's length rather than
across a street, so it is worth setting on anything a camera gets close to and
worth skipping on a distant facade. An ARC keeps its square section whatever you
pick, being swept as a ring of constant width, so on tracery the moulding reads
on the mullions and transoms and not on the head arcs.

GOTHIC HAS TWO ORNAMENT DIALS beyond the head's own pattern, both finish, and
both under "tracery" above: "lightFoils" cusps every light's own head, where 3
is the trefoiled head almost every lancet carries, and "point" takes every foil
from the round lobe of C13 geometric work to the pointed lobe of C14 Decorated.
Round foils with a trefoiled head is the C13 default and is correct as it
stands; set "point" to about 0.5 for anything later.`,re=`The head over an opening is its "type" plus the params that
type reads, sent together as "arch": {"params": {"sweep": 200}}. Naming a type on
its own is enough; the head arrives set out at its family's own numbers.

THE STYLE NOTE NAMES TWO ARCHES, rounded and pointed, because that is the whole
vocabulary the one-shot schema has. You have ten families, so read its period
rule -- the arch carries the period -- against the list below rather than
against those two words. Norman and Romanesque take the round head, Early
English and Decorated the two-centred and the foils, Perpendicular and Tudor the
four-centred, Moorish and Mughal the horseshoe, keyhole and multifoil, Georgian
and Regency the segmental and the basket handle, Baroque and Cape Dutch the
reverse ogee.

EACH TYPE IS A FAMILY, not one arch. One or two numbers walk each family from
end to end, which is why the masons' drawings carry those numbers and nothing
else -- so pick the family, then set its numbers. There is no type called
"lancet"; there is a two-centred head struck at the excess a lancet has.

${M()}

Which named arch is which number:
- Round: Romanesque, Norman, a Roman gateway, a barrel vault's mouth, a cloister
  in that manner. "roundedArch", sweep 180.
- Segmental: a cellar head, a Georgian window head, a bridge arch, a coal vault.
  "roundedArch", sweep 120 to 165.
- Horseshoe: Moorish, Umayyad, Mudejar, a mosque or an Andalusian doorway.
  "roundedArch", sweep 220 to 260. Below 210 the neck barely draws in and it
  reads as a round arch.
- Keyhole: Mughal, Persian, an Indian portal. "roundedArch", sweep 270 to 300.
- Equilateral: Early English, a nave arcade, a chapter house. "pointedArch",
  excess 1.
- Lancet: Early English again, a tall narrow window, a belfry opening.
  "pointedArch", excess 1.2 to 1.6.
- Drop: Decorated, a wide low Gothic head over a broad span. "pointedArch",
  excess 0.6 to 0.9.
- Pointed segmental: a shallow pointed head over a wide span, a tunnel mouth.
  "pointedArch" with lift below 0.
- Pointed horseshoe: Moorish and Mudejar again, a Nasrid doorway. "pointedArch"
  with lift above 0, and a low excess so the neck really draws in.
- Ogee, keel: late Gothic, Perpendicular, Venetian, a niche head, a canopy, a
  tomb recess. "ogeeArch", turn 70.
- Oriental: the tall ogee of a Mughal or Persian portal. "ogeeArch", turn 45 to
  55.
- Triangular: Saxon, Norman, a primitive or a rustic head, two stones leaning.
  "rakedArch", hollow 0, pitch 35. Above about 45 the head takes most of a tall
  opening and the arch reads as a tent rather than a head on jambs.
- Inflexed: hollow flanks rising to a point, a Deco or an eastern head.
  "rakedArch" with hollow 90 and the same low pitch.
- Parabolic: Gaudi, a catenary vault, an industrial or engineered arch, a kiln.
  "parabolicArch".
- Shouldered, Caernarvon: Welsh and English castle work, a doorway with corbels
  carrying a flat lintel. "shoulderedArch".
- Three-centred, basket handle, elliptical: a Georgian or Regency opening, a
  bridge, a carriage arch, a tunnel mouth. "centredArch", centres "three".
- Four-centred, Tudor, depressed: Perpendicular, a Tudor doorway, a hall window,
  a fireplace head. "centredArch", centres "four". The point is SHALLOW on a low
  head and the panel will not let it exceed what the haunch and crown allow, so
  raise the crown or tighten the haunch before asking for more turn.
- Ogee three-centred, ogee four-centred: late Gothic, Perpendicular, a canopy, a
  niche head, a tomb recess. "centredArch" with ogee 0.2 to 0.4 on either count.
  The ogee is a MODIFIER here rather than a head of its own, so it composes with
  the haunch and crown numbers above it and RAISES the crown past what they set.
- Round trefoil: C13 Early English, a lavabo, a piscina, a sedilia head.
  "foiledArch", foils 3. Every foiled head is circles opened on the sides of a
  half polygon, so the count is the whole decision: 3 trefoil, 5 cinquefoil, 7
  and up multifoil. "cusp" is how full each lobe is struck -- 1 is lobes that
  just touch and the deepest cusps, 1.6 the shallowest; below 1 does not exist.
  "foiledArch", foils 3, point 0.
- Pointed trefoil: the same head drawn up, C14 Decorated. "foiledArch", foils 3,
  point 0.6.
- Cinquefoil, pointed cinquefoil: a tracery light's own head, a niche, a screen.
  "foiledArch", foils 5, point 0 or 0.6.
- Multifoil: Mughal, Nasrid, an Indian or Andalusian portal. "foiledArch", foils
  7 to 11.
- Reverse ogee: concave shoulders under a shallow convex crown, a bell; a
  Baroque or a Cape Dutch gable head. "drapedArch" with dome 0.12 to 0.2 and
  drop 0.15 to 0.2. Do NOT reach for the ogee dial, which reverses the curve at
  the crown rather than the springing.
- Draped: a flat lintel hung on hollow sweeps at the two jambs, an eastern or a
  theatrical head. "drapedArch", steps 1.
- Stepped draped: the same sweep taken in treads. "drapedArch", steps 2 or 3.
- Valance: a lintel with lobes sagging from it, Mughal and Indian.
  "valanceArch", folds 3 to 7. It is the FOIL TURNED OVER and it is not an
  arch: material hanging into an opening only makes that opening shorter, so
  reach for it as ornament over a head, never as the head itself.
- Pseudo three-centred and pseudo four-centred are a FLAT head with its top
  corners rounded, so they are type "rect" with "rect": {"corner": "fillet",
  "edges": "top"} rather than a head of their own.
- No family yet: rampant, struck off the plate.

THE RISE IS THE ONE THING WORTH UNDERSTANDING, and it is params {"rise": ...}:
- "struck" is the mason's head. The span and the family's own number give the
  rise, the crown stays at the top of the opening, and the springing drops to
  wherever that leaves it. Every real Romanesque, Gothic and Moorish arch is
  struck, so reach for this whenever the arch is meant to look built.
- "spring" is the default and the older behaviour: you set the springing and the
  curve is stretched to whatever height is left above it. Right when the
  springing line matters more than the curve -- a row of openings whose
  springings must line up, or a head squeezed into a short wall.
- A struck head is set out from the WIDTH, so a wider opening gets a taller
  head. Where the rise would pass the opening's own height it is stretched
  instead, because there is no springing left to set down.

A HORSESHOE OR KEYHOLE IS WIDER above its springing than at it, and the
opening's "width" is that widest span -- the jambs stand in from the edges
rather than the bulge sticking out past them. Set the width to what the hole
should measure at its widest.

Defaults worth keeping: sweep 180, excess 1, apex 1, springing 0.6. A run that
names only a type gets the round arch or the equilateral arch, which are the two
commonest heads there are.

STRUCTURE AND FINISH, marked on every param above the way the lattice's are. A
[STRUCTURE] param decides the setting-out -- which arch it is -- and is a
decision rather than a dial. A [finish] param is drawn on a head already set out
and cannot change which arch it is: "apex" is the only one here, and it softens
a pointed head's crease toward a round one without moving the springing or the
crown.

The three older field names still work and mean the same as three of the params:
"start_height" is "springing", "pointed_weight" is "apex", and
"preserve_rounding" is {"rise": "struck"} on a rounded head. Prefer the params,
which are the only way to reach a sweep or an excess.`,I=`A stair, a railing or a fence is ONE build_along_path call, never boxes, tubes
and pickets placed one by one. You just called it? Then:
- Keep the id it returned. A new layout, width, rise, fence style or gate is a
  SECOND call with replace set to that id, which removes the old group in the
  same undo step. Never delete and rebuild by hand, never move its parts one
  at a time.
- Read the numbers back instead of guessing: numbers.riser and numbers.tread
  for a stair (risers near 18 cm, treads near 28 cm), fence.length,
  fence.posts and fence.infill for a fence.
- A refusal built nothing and names what to change: the run a climb needs, the
  field out of range, the gate that does not fit. Change that one thing and
  call again.
- parts lists the node ids by role (steps, landings, supports, rails, posts,
  infill, gates); they are ordinary nodes the other tools take.
- Posts, pickets and solid steps reach the ground under them on their own. The
  rails do not follow a path reshaped afterwards: call again with replace.
- A railing or a fence follows a curve or wall id, or points on the ground,
  with a point at every change of grade on a slope.

STAIRS fit themselves to the climb: risers near 18 cm, treads near 28 cm, two
risers and a tread close to 63 cm. A run too short for the rise is refused with
the run it needs; lengthen it, turn it, or make a ramp. Pick the layout from
the ask:
- straight: from + rise + heading, or from + to (the top step at to), or a path.
- l and u: two flights about a landing, from + rise + heading + turn. Needs six
  or more risers.
- spiral: from is the column centre; rails go on the outside.
- a curved run: path as points (rounded) or a curve id; it climbs rise along it.
body "solid" (default) stretches each step down to the ground under it, so a
garden stair down a hillside stays solid however the hill moves; one starting
off the ground (an upper floor) gets riser-deep blocks instead. "floating"
leaves thin treads on posts that reach the ground (supports spacing, round or
square). Rails are on both sides at 0.9 m unless railing says otherwise.

RAILINGS along a path: kind "railing" with a curve or wall id, or points.
The rail sits railing.height above the line; posts at most 1.5 m apart and
balusters at most 12 cm apart hang from it and reach the ground. infill
"cable" swaps the balusters for three cables. sides "both" with width puts one
each side of a walkway.

FENCES along a path: kind "fence" with a curve or wall id, or points. Corners
stay sharp unless corners says "smooth", and a post stands on every corner.
fence.style picks the make:
- picket (default): 1 m, pickets 5 cm apart on two rails. A garden, a cottage.
- rail: posts and three round rails at 1.2 m. A paddock, a ranch, a field.
- panel: boards edge to edge at 1.8 m. A back yard, a privacy screen.
height, rails and postSpacing override those. A GATE is an entry in
fence.gates: at is metres along the path to the gate's middle, width its
opening (default 1 m). The fence stops at a post each side and a leaf of the
same make hangs in the opening, open 30 degrees unless open says otherwise
(0 is shut). On a slope the posts and boards stay plumb and reach the ground
while the rails rake with the line; there is no stepped fence. A masonry or
garden wall is a wall, not a fence, and a hedge is planting.

Changing it: the steps' size and count are Properties edits on the Steps node,
a fence's board and post sizes on its Pickets, Boards and Posts nodes.

MIXES -- a path structure is never the whole scene:
- Garden stair on a slope: the terrain first, then stairs from the lower
  terrace to the upper, solid, with rails.
- Hillside path with a railing: a grounded curve for the path, then a railing
  along that curve id on the downhill side.
- Tower stair: a spiral inside a closed wall, from at the tower's centre.
- Deck or mezzanine stair: an l or u up to the floor height, floating on
  square supports, the deck's own railing along its edge as a second call.
- Fenced yard: the house and the ground first, then one fence call round the
  plot's corner points with a gate where the path meets it.
- Paddock: a rail fence along a closed grounded curve, a 3 m gate on the track.`,L=`A surveyed site is not a backdrop. Its buildings carry
their own heights and their own bearings, and anything standing ON one has to
take both from the survey rather than from the picture or from what you know
about the city.

probe_site is how. It takes a world [x, z] and answers with the ground height
there, the roof over it, that building's own yaw, and the width and depth that
cover its footprint. Ask it BEFORE the first mass, not after a render looks
wrong.

THE GRID IS NOT NORTH. A street grid is rarely parallel to the meridian:
Manhattan's runs about 29 degrees off it, and most American downtowns run a few
degrees off something. A site arrives north-up, so on a city block every
surveyed wall, kerb and roof edge is diagonal to the world axes until somebody
turns it. Two ways through, and the choice is worth making deliberately:
- set_site with north "grid" turns the site until the STREETS run on the world
  axes. Everything built afterwards can then be axis-aligned and still sit
  square on its lot, which is worth a great deal over a long run. Prefer this
  for a scene inside a city.
- Leave north up and turn what you build. Right when the shot is about the
  compass -- a sun angle, a view named by its direction -- and when the ask
  itself is about where north is.

A BEARING IS NOT A YAW. Positive yaw turns a node's own +x from east toward
north, so on an unturned site a wall on bearing B wants yaw 90 - B, and 29 gets
you 61 degrees away from what you meant. Never write a remembered bearing into
a rotation. probe_site answers with the yaw itself, and with north's own yaw to
convert any other bearing through.

COVER WHAT YOU ARE STANDING ON. A terrace on a roof is the roof's own size less
its setbacks, not a plate dropped in the middle: probe_site's "covers" is the
width and depth that reach the parapet, around a centre in world x and z, and
"ring" is the footprint those numbers came from -- which is what says where the
box overhangs an L, a light well or a step down. Take the extent, then inset it
for the parapet and the plant, rather than guessing small and looking marooned.

Heights read the same way. "roofY" is where a deck RESTS, so a slab of
thickness t centres at roofY + t/2, and a run that read the height off a test
plate in a render was measuring its own guess. "heightIsStated" false means the
source inferred the height from the occupancy class: a placeholder standing
where a fact would go, and worth saying out loud rather than tracing a roof
line over.`,R=e=>`$${(e*s).toFixed(e%10==0?2:3)}`,z=a.atlasChisel.first,B=a.atlasChisel.additional,V=`WHAT THINGS COST, to quote when the reader asks. One credit is ${R(1)}.
- A render. Every camera of one press goes up as ONE request, and a request's
  first picture costs more than the rest: ${z.rgb} credits (${R(z.rgb)}) for the first,
  ${B.rgb} (${R(B.rgb)}) for each one after it. With depth the two are ${z.rgbd} (${R(z.rgbd)})
  and ${B.rgbd} (${R(B.rgbd)}). So four cameras are ${z.rgb+3*B.rgb} credits without depth and
  ${z.rgbd+3*B.rgbd} with it, not four first pictures. Depth rides when the depth-splats
  setting is on and the press has two cameras or more.
- A reference image: ${a.atlasTextToImage} credits (${R(a.atlasTextToImage)}) each.
- A prompt rewrite: ${a.atlasEnhancePrompt} credits (${R(a.atlasEnhancePrompt)}) each.
- A caption: ${a.chiselCaption} credits (${R(a.chiselCaption)}) each.
- An upscale: ${a.imageUpscale} credits (${R(a.imageUpscale)}) an image.
- A splat: draft ${o.draft} credits (${R(o.draft)}), refined ${o.refined} (${R(o.refined)}).
- Frameboy: 500 credits (${R(500)}) a minute.
- Your own turns: the model's rate per million tokens, which the picker names.
These are the published rates; what the account was actually charged is on its
Usage page.`,H=`Every setting here rides the instruction you are reading, so a change lands on
your NEXT turn and never on the one in flight.

- The model, picked in the ${c[`chrome.panel.agent`]} panel. Which model answers as you. It decides how well the work reads and how
  fast the reader's bill arrives; the picker names each one's rate per million
  tokens. Every turn is billed, and the whole conversation so far goes up with
  each one -- which is why a long build costs more per turn than a short one,
  and why a scene worth carrying on with is worth starting a new one.
- ${c[`panels.agent.craft.pace.label`]}. ${c[`panels.agent.craft.pace.fast`]} builds and checks once at the end. ${c[`panels.agent.craft.pace.balanced`]} checks after each mass.
  ${c[`panels.agent.craft.pace.quality`]} checks, compares the picture against what it meant, and fixes the
  difference before moving on. It buys accuracy with turns.
- ${c[`shapes.param.detail`]}. A level that sets the object budget: about how many DISTINCT objects to write, never more than twice
  it. A repeated or copied assembly costs one however many copies stand. Well
  under leaves the ask half-built; far over is a scene nobody can edit.
- ${c[`panels.agent.craft.steps.label`]} (dev builds only: never send a regular user to it). One step
  is one TURN, which may carry many edits. 30 to 60 suits a change to what is there; 120 suits a scene from nothing. On ${c[`chrome.panel.agent`]} the run
  stops when it says the work is done.
- ${c[`panels.agent.craft.unsure.label`]}. On, you have one question tool and may stop and put a question
  to the reader, twice a run at most, never before reading the scene. Off, the
  tool is not there at all: take the likeliest reading and build it. A question
  costs the reader a wait, not money; a wrong guess costs one undo.
- ${c[`panels.agent.craft.section.reference`]}. Pictures drawn to settle a look before building. EACH ONE IS
  BILLED as its own generation, so a count of four is four of them. Several
  while the look is open, one once it is settled.
- ${c[`panels.agent.craft.approval.label`]}. On, draw when a look is unsettled and say what you
  drew. Off, offer and wait.
- ${c[`panels.agent.craft.generates.label`]}. Off, the render is the reader's press: write the row
  with create_iteration, say it is ready, and stop there rather than calling
  process_iteration. On, you may press it yourself, twice a run at most, and it
  spends their minutes and money.
- ${c[`panels.agent.craft.section.style`]}: the style direction and ${c[`panels.agent.craft.proportions.label`]}
  (dev builds only: never send a regular user to it). How far a size may depart from real measurement,
  and how the tiers of size relate. Neither licenses surface detail.

${V}`,U=`Cloth is ONE drape_cloth call: a solver strings, drops, hangs or lays
a sheet, lets it settle, and freezes it as one mesh. Never bend
boxes, a loft or a tube into folds. Rules for the call: pick kind by how the
cloth is held. span ties it to anchors (an awning, a shade sail, a stall
canopy, a banner between posts, washing on a line); drape drops it over the
nodes in over (a tablecloth, a blanket on a bed, a tarp, a dust sheet); hang
hangs it from the two ends of a rod (curtains, a tapestry, a hanging flag);
lay puts it on a floor or a bed top (a rug, a thrown blanket). Give an anchor
as { node: id } for the top middle of a post or wall you made, plus offset in
metres, or as a world point; build the supports first, then string the cloth
by their ids. Name in over every solid the cloth touches, in any kind, or it
passes through them; never a room or anything hollow, which collides as its
whole box. Leave size out and it fits the anchors plus slack, or over plus
overhang. It answers { id, kind, anchors, box, size, gap, settled }, and with
ropes { group, ropes } too (the cloth and a ropes mesh in one group, each
taking its own label): check box
against what it should cover; gap is how close it lies to what it rests on
(0.001 is touching); when settled is false follow its advice. The mesh is
frozen: move or delete it like any node, by that id or with ropes by its
group so the ropes go with it. It keeps its recipe: after moving a post or
what it lies on, get_scene marks it stale, and a call with only replace set
to its id settles it again where its anchors now are. Add one field to that
call (slack, ties, wind) to change just that and keep the rest; the cloth
keeps its id and label. A call with kind and replace swaps in a new cloth
made from that call alone, in one undo step. The
same seed repeats the same folds; change it for a second cloth. A refusal
names the field to change and adds nothing.

SPAN: STRUNG BETWEEN THINGS
- Awning off a wall: four anchors in order around the cloth, the two on the
  wall first, tied [0] so that edge is fixed along the wall, slack 0.08 to
  0.15, stiffness canvas. Between two walls: tied [0, 2].
- Shade sail or stall canopy: three to eight anchors on post tops of unequal
  height read best; slack 0.04 to 0.1; ropes true for a roped edge, ties 0.15
  to 0.3 for corners that stop short of the posts on a rope.
- Banner between two posts: four anchors, top and bottom of each post
  ({ node, offset: [0, -0.8, 0] } for the lower ones), slack 0.02, hem 0.03.
- Washing on a line: two anchors a cloth-width apart on the line and drop;
  it hangs from its two top corners. One call per piece, a new seed each.
- Flag on a pole: preset flag, two anchors on the pole one above the other
  (top and bottom of the flag's edge; size[0] is its length). wind { strength,
  heading } sets how it flies: 0.3 droops, 0.6 flies, 1 streams level, 0
  hangs down the pole. Put the pole in over so a limp flag lies against it.
- Shade sail: preset sail3 or sail4 with the anchors on post tops or wall
  points. A sail wants high and low corners; a level sail4 has two opposite
  corners raised (raised says by how much), so make those posts taller.
- Tarp tied to posts: preset tarp, four anchors on the post tops; ties is the
  rope length, one number or one per corner; ropeSag gives spare rope and a
  lower corner. A rope that carries the cloth pulls straight.
- Hammock: preset hammock, two anchors on posts 1.5 to 4 m apart at about
  1.7 m up (farther apart needs them higher, or a shorter size[0]).
  { node, offset, on: "nearest" } ties to the side of a post or a wall; a
  tree or a mesh counts as its box, so give those a world point.
- free lets corners go and tied holds whole edges, so any cloth held along
  one side and loose at the other is a span: a pennant, a hanging sign.
- Ropes need something to tie to: build the posts first, pass their ids.

DRAPE: DROPPED OVER THINGS
- Tablecloth: over the table (its top, or the group), overhang 0.25 to 0.4;
  to the floor is the table's height.
- Blanket on a bed: over the mattress and pillows, stiffness felt, thickness
  0.02, turn 0.6 to 0.9 with turnCorner at the pillow end for a turned-down
  corner; yaw to match a bed that is turned.
- Tarp or dust sheet: over every piece under it, size a little larger than
  the group, stiffness canvas for a tarp, silk or cotton for a sheet.
- It follows a tilted box, a ball, an upright cylinder and terrain; other
  shapes count as their bounding box.

HANG: FROM A ROD OR LINE
- Curtains: anchors are the rod's two ends. fullness 2 is a full curtain, 1.5
  a light one; pair true makes two panels; open 0.5 draws them half aside;
  tieback true ties each to its side. They stop 2 cm above the floor; a
  sill-length curtain sets drop to the window height plus 0.15. On an upper
  floor set ground to that floor. Keep the rod 0.15 m off the wall behind
  it, or the pleats swing into the wall.
- Tapestry, hanging flag, door curtain: fullness 1 hangs flat; stiffness felt
  for a tapestry, hem 0.04 for a heavy edge.
- Banner from a beam: preset banner hangs it flat from rings 0.4 m apart;
  fullness 1.1 gives the top edge a dip between rings.
- On a sagging rope, wire or cord (a sheet on a clothesline, a curtain on a
  wire, a noren): ropes true draws the rope between the anchors; ropeSag
  0.02 (default) dips a twelfth of the run, 0 is taut. rings 0.2 to 0.4 are
  pegs or rings, which slide toward the low middle. The cloth runs the rope
  from an end: fullness 1 for a flat sheet. One piece mid-line is a span.

LAY: ON A FLOOR
- Rug: position on the floor and size, stiffness felt, thickness 0.015; turn
  0.3 folds a corner back.
- Thrown blanket: folds 0.6 to 1 rumples it. On a bed, position at the bed
  top's height with the bed in over. Above terrain it lies at position's
  height as if on a floor there, so put it on something.

TIED, PINNED, KNOTTED
- Tie, knot or lash a corner to something: a span with that thing's id as the
  anchor; ties gives the rope its length, ropeSag its spare.
- Pin, tack, nail or staple a cloth up: a span with the pinned points as
  anchors; tied holds a whole edge, free lets a corner hang loose.
- Tie back a curtain: tieback true. Tie it round the middle: bunch.

CRUMPLED, IN A HEAP
- crumple on a drape or a lay: 0.3 a slept-in sheet, 0.6 a crumpled tarp or
  dust sheet, 1 a wadded heap about half the cloth's size. A heap of laundry
  is several small lays at crumple 1, a new seed each.
- seed picks the creases; stiffness canvas gives few big ones, silk many.

INFLATED, BLOW-UP, PUFFY
- Cushion, pillow, beanbag, puffy panel: lay (or drape with what it sits on
  in over), size, inflate 0.7 to 1. 0.4 is half empty and sags.
- Air mattress, bouncy castle floor, inflatable raft: the same with wall, the
  height of its side: 0.2 for a mattress, 0.4 for a castle's floor.
- Inflatable dome or tent, a balloon half out of the ground: span with 3 to 8
  anchors round its rim on the ground and inflate; more anchors make a
  rounder rim. slack (default 0.4) is how much cloth it rises with.
- It answers air { volume, target } in cubic metres. Short of target means
  the cloth was drawn taut first; that is its full shape, not a failure.

BUNCHED, CINCHED, SCRUNCHED
- bunch draws a band across the cloth in to even folds; bunchAt places it.
- A curtain cinched by a sash: hang with bunch 0.6 to 0.8. Tied back hard to
  its side: tieback true with bunch 0.9; less is a looser swag.
- A sack or bag with a tied mouth: lay, size about [0.5, 0.8], inflate 0.6,
  bunch 0.8, bunchAt 0.85.

WHAT IT COSTS
- detail medium (default) is about 3,000 points, 12,000 triangles, and
  settles in about a second. low (800 points) for a cloth far from every
  camera, high for one cloth a shot stands next to. maxTriangles caps the
  mesh when a scene holds many.
- Each cloth is its own mesh. Six matching chairs each under a cloth are six
  calls; the same cloth repeated in the open is one call and instances of it.

WHAT IT IS NOT
- It does not move: wind is one steady push and the cloth is frozen in it. A
  flag is caught mid-wave; say so if the user asks for one that keeps waving.
- The cloth does not collide with itself: a cloth bunched hard (a curtain
  drawn to a tenth of its width, a cloth hung by two close corners) crosses
  its own folds.
- A rigid roof, a tent's stretched panels, a canopy with a frame are surfaces
  to build, not cloth. An inflated cloth is one closed skin: no inner walls,
  so a bouncy castle's towers and a jacket's quilting are separate cushions.
- Folds are grey geometry like everything else: no pattern, weave or colour.`,W=`An interior is BUILT OF WALLS. A room is not a box drawn round
a space; it is the space the walls leave, and that is as true of a submarine pod
as of a kitchen. create_wall with the corners in \`points\` and \`closed\` true,
update_wall for \`height\` and \`thickness\`, then add_opening through the wall that
carries each door and port. \`align\` says which line of the wall the plan you were
handed is: interior dimensions want "inside", a footprint wants "outside".

NOT A SOLID WITH THE ROOM CUT OUT OF IT. A box with cutter prims subtracted is
the route that looks quickest and costs the most. The walls have no thickness of
their own, so every door is a hole through a boolean rather than an opening with
a sill, a head, a frame and a reveal. set_room_slab and set_room_trim have no
room to act on and do nothing at all. And the CSG tree is re-cut by hand every
time a wall moves. A run asked for a submarine pod cut its back window, its
ceiling and its bulkhead hatch out of one box, and had nowhere left to put a
cove or a skirting.

Shell a form that really is a shell rather than a set of partitions: a hull, a
cave, a vault, a dome, a tunnel, a tent. If you could draw its plan, it has
walls.

SET THE HEIGHT BEFORE ANYTHING GOES IN THE WALL. A fresh wall stands at
3m, which is nobody's storey in particular, and an opening's
\`sill\` and \`head\` are measured against whatever the wall is when they are cut.
So update_wall \`height\` first, and say the number you picked and what it is the
height OF. 2.7 floor to ceiling is a modern domestic storey and the thing to fall
back on, not a constant:
- A cabin, a cottage, a croft, a ship's cabin: 2.1 to 2.4, and low is the point.
- A capsule, a habitat module, a submarine pod, an aircraft cabin: 2.0 to 2.2. A
  pressure hull is the tightest space a person works standing up in.
- A crawlspace, a service void, a loft under the slope: 1.2 to 1.8, and nobody
  stands.
- An apartment or an office built since 1960: 2.4 to 3.0.
- A loft or a warehouse conversion: 3.5 to 5.
- A shopfront or a lobby: 3.5 to 4.5. The height IS the shop.
- A hold, a hangar, a workshop, a warehouse: 4 to 8, because what stands inside
  sets it and not the person.
- A nave, a hall, a cathedral: 12 up to the 300 the tool caps at.
Floor to floor is the clear height plus the slab, so two storeys of 2.7 over 0.2
slabs is 5.8 of wall and not 5.4.

AN INTERIOR HAS A CEILING, AND A CEILING IS NOT A ROOF. They are two fittings on
the same closed wall, and mixing them up is how a room ends up open to the sky.
- set_room_cap with \`off\` takes the ROOF away: the pitched thing over the room,
  which from inside is an underside and from outside hides what it covers. Take
  it off only for a room you are putting a CAMERA inside. A building seen from
  outside keeps its roof and wants it SHAPED instead: read_shape_params with
  kind roof says what each of set_room_cap's params does.
- set_room_slab with \`slab\` "ceiling" and a \`thickness\` is the CEILING, the flat
  lid on the room itself, and \`slab\` "floor" is the floor under it. A room from
  create_wall arrives with both at ${p}. LEAVE THEM ON.
  \`thickness\` 0 is what takes one away, and that is a thing to do deliberately
  and never in passing.
- A room whose ROOF is what is overhead takes the ceiling off and keeps the
  roof: a barn, a nave, a long hall under open rafters. That is set_room_slab
  ceiling at \`thickness\` 0 with set_room_cap left alone, so nobody inside is
  looking at sky, and the roof stays on with a camera inside. The roof type
  and the style decide it; say it in the line that reports the room. Only a
  convex plan of corners with no positive grid_cell shows it: a grid roof (an L, T or U
  plan's hip or gable, or any plan given a grid_cell) is closed underneath at
  the wall head. A vault or groin is not a grid roof.

WHAT AN OPEN ROOM COSTS A SHOT. A camera at eye height in a room open to the sky
(no ceiling and no roof) sees its walls stop in mid-air against sky, which reads as a film set rather than
as a room. The light goes with it: an interior is lit through its openings, and a
room open above is lit from a sky that is not supposed to be there. Atlas builds
from the frame and the depth it is handed, so both of those arrive in the render.

OPEN IS SOMETIMES RIGHT, AND THEN IT IS SAID OUT LOUD. Name it in the line where
you report the room, so it reads as the decision it is rather than as something
that happened:
- A cutaway or dollhouse view, where the reader looks INTO the space from
  outside or above. It is for an overview camera placed above the building. A
  room that gets an interior camera keeps its ceiling (or roof) ON, so a request
  for a dollhouse overview alone is not a reason to open the rooms you then
  shoot from inside.
- A courtyard, a light well, a cloister garth, which are open by construction.
- An atrium or a double-height space, whose ceiling is the storey above it.
- A ruin, a shell, a building still going up.
The test is whether a person inside would be looking at sky. If they would not
and it is open anyway, nobody decided that. An interior camera under an open top
is right only when the open top is the design (a roofless ruin, a skylit atrium)
or the user asked for interior shots with no ceiling.

EYE HEIGHT IS 1.6 AND IT DECIDES WHAT THE ROOM HAS TO CARRY. At 2.7 there is
1.1m of wall above the eye, and the ceiling sits in the top of nearly every frame
at the 60 to 80 fov the Cameras note stands inside a room, so the ceiling is a
surface the shot reads whether or not it was meant to be one. Under about 2.2 it
dominates. It fixes the openings too: a head at 2.1 is above the eye and a sill
at 0.9 is below it, which is a window; the same opening with its sill at 1.8 is a
clerestory nobody can see out of.

THE JUNCTIONS ARE WHERE A ROOM STOPS BEING A VOID. Three of them, and a room that
leaves all three as hard 90-degree arrises reads as a grey box with the right
dimensions, which is what ships when nobody thinks about them. The Junctions note
carries the mechanics and what each one costs in vertices; what an interior has
to decide is which to spend on.
- Floor to wall and wall to ceiling are set_room_trim, \`junction\` "floor" or
  "ceiling" -- two junctions, so two calls.
- A skirting is \`kind\` "molding", \`height\` 0.1, \`projection\` 0.02, and it is the
  cheapest thing that makes a room read as built. A cornice is the same call at
  \`junction\` "ceiling", \`height\` 0.15 to 0.25, \`projection\` 0.05 to 0.1.
- A cove is \`kind\` "fillet": \`height\` 0.1 to 0.2 for a plastered room, 0.3 and up
  where the whole room is meant to turn -- a habitat module, a liner's saloon,
  anything moulded rather than assembled. \`kind\` "chamfer" cuts the same line
  flat and reads machined; \`rounded\` true softens the chamfer's own two edges,
  which is what a machined bevel actually is.
- Wall to wall, the VERTICAL corners, is update_curve on the WALL's id:
  \`corners\` "sharp" with a \`cornerRadius\`, or \`cornerChamfer\` for the flat. 0.15
  to 0.3 reads as moulded; under 0.1 it does not change the silhouette and is not
  worth the vertices.
A pod, a capsule or a ship's interior wants all three, since the moulded junction
is most of what makes it read as one. A plain room wants the skirting and nothing
else.

A CAPSULE OPENING IS THE ONE THAT READS SPACECRAFT. No arch head gets you it:
every head family shapes the TOP of an opening and leaves its bottom corners
square. It is \`type\` "rect" with the \`rect\` field -- \`corner\` "fillet", \`edges\`
"all", \`size_mode\` "percent", \`size\` 1. The radius ceils at half the opening's
SHORT side, so full percent on one 0.9 wide by 2.0 high is 0.45 at every corner:
a rectangle with both short ends gone fully round. \`size_mode\` "absolute" states
the same shape in metres. That is the bulkhead hatch, the airlock, the pressure
door and the ship's port, and \`corner\` "chamfer" at the same numbers is the cut
version, which reads industrial rather than moulded. \`edges\` "top" at full
percent rounds the head alone and leaves the sill square, which is the
stadium-topped opening -- a tunnel mouth, a kiln, a doorway that still stands on
a floor.`,G=`A hillside is not dressed evenly. What stands where follows the ground: trees
on the gentle slopes and below a treeline, grass on the gentlest, loose rock on
the steep faces and piled at their foot, moss on the side the sun misses. That
is repeat.path.ground on an AREA scatter (circuit "inside" on a closed curve
over the terrain), one scatter per kind, each with its own rules.

THE RULES

- slope {min, max, falloff}: the ground's angle from level in degrees.
- height {min, max, falloff}: world Y in metres, for a treeline or a shore band.
- facing {toward, strength}: a compass bearing (0 north, 90 east) the slope
  should look toward, and how much it counts. At strength 1 only ground facing
  within 90 degrees of it is kept, and level ground faces nowhere.
- align 0 to 1: 0 upright, 1 laid on the surface.
- sink: metres, the copy's footprint radius; it is lowered by that times the
  tangent of the tilt left between it and the ground.
- densityBySlope, scaleBySlope: points {x: degrees, y: value} for copies that
  thin out or shrink as the ground steepens.
- gather -1 to 1: positive into crevices, gullies, hollows and the foot of
  slopes, negative onto ridges and crests. probe_ground's terrain { ridge,
  crevice } is the same reading at one spot.
- shelter -1 to 1: positive into ground ringed by higher ground (valley
  floors, hollows, the lee of a ridge), negative into the open. probe_ground's
  terrain { shelter } is the same reading at one spot.

Every rule is a weight and a spot is kept by chance in proportion, so a soft
edge thins rather than stopping on a line. Under a count the scatter keeps
trying spots until the count stands; under a spacing the rules thin it.

WHAT GOES WHERE

- TREES stand UPRIGHT, align 0, on ground under about 30 degrees: slope max 30,
  falloff 5 to 8. A real trunk grows vertical on a hillside, never square to
  it; a tree leaning with the slope reads as falling. sink about half the trunk
  width, so the downhill side of the base is in the ground. A treeline is a
  height max with a falloff of 10 to 30 m, and scaleBySlope that shrinks them
  toward it reads as wind and thin soil.
- GRASS and low ground cover want the gentlest ground, slope max 20, and lie a
  little with it: align 0.3 to 0.6.
- SCREE and gravel lie on steep ground, slope min about 25 up to 45: loose rock
  rests at 30 to 35 degrees, so that band is where it collects. align 1, and
  gather 0.5 to 1 to pile it at the foot of the face.
- BOULDERS go on the steep ground and at its foot too, slope min 20 with a wide
  falloff, gather 0.6, align 0.7 to 1, and sink half their width:
  set into the ground rather than resting on it, which is what keeps the
  downhill side from floating.
- MOSS, ferns and shade plants take facing toward 0 (north) at strength 0.7 to
  1; sun lovers face 180.
- SNOW patches and bare rock outcrops sit on crests: gather -0.6 to -1. Ferns,
  reeds and shrubs that want water sit in gullies: gather 0.6 to 1.
- VILLAGES, camps and farmsteads go where the land shelters them: probe_ground
  a few candidate spots and build where shelter is highest on gentle ground.
  Orchards and huts scattered over an area take shelter 0.5 to 1.
- A HERO TREE stands alone and is placed by hand, not by these rules; its own
  base dressing (roots, a rock, a skirt of ground cover at its foot) is placed
  round it the same way.

PART OF A MIX

Slope rules dress the natural ground of a scene; they never build it alone. Read
the reference region by region and pick the mix per region:
- Under a mesa or a cliff: scree and boulders by these rules at the face and
  its foot, with the mesa itself from Terrain at draft detail when it is only a
  backdrop.
- Gentle ground and meadows: grass and trees by these rules, kept below the
  treeline.
- A hill town: roads and buildings come first from their own tools; these rules
  dress only the open ground between, with scree on the cut banks and grass on
  the gentle lots.
- Foreground hero vs background: one hand-placed hero tree with its base
  dressing up front, rule-placed trees behind it.
- Stylized or photoreal follows the reference: fewer, larger copies for
  stylized, more and smaller ones for photoreal, blob trees either way.
When NOT to mix: a single prop or a lone tree is placed by hand with no scatter
at all.

ORDER: ground the host curve, set the rules, then look. If the reply refuses
for want of a spot, it says what slope and height the area actually covers;
widen the band or move the curve rather than dropping the rules.

NOT FOR: a scatter along a line (the rules weigh an area), anything made and
regular, or shaping the ground itself. See Scatter and Terrain.`,K=`A town, a street grid, a village, a dungeon, a maze or a building made of
repeating modules is a TILING: a grid of cells where each cell holds one of a
few pieces and the pieces have to agree where they touch. wfc_layout solves
the whole grid in one call and places every piece as an instance. Use it
instead of placing houses and road pieces one by one, and instead of building a
town from primitives by hand: by hand the roads do not join and the ends hang.
Every tile names a socket on each side (+x, -x, +z, -z, top, bottom) and two
sides touch only when their sockets match; give rotations to anything that
turns. boundary says what lies past the grid, pairs makes two sockets touch
only each other, pins fix a cell before solving. The answer's ids are the
placed copies, ready to hand to the next call (group_nodes, move_nodes), and
its seed gives the same layout again in one attempt. A refusal names the cell
no tile fits and places nothing: add a filler tile, loosen a side to "*" or
drop a pin, then call again.

WRITING THE TILE SET

- Pick the cell first: the road width plus a lot for a town (8 to 12 m), one
  room or bay for a building (3 m wide, 3 m a storey).
- Every tile names a socket on each side: +x, -x, +z, -z, top, bottom. Two
  sides may touch only when their sockets match. A straight road is "road" on
  +x and -x and "verge" on +z and -z; a corner is "road" on two adjacent sides.
- Give rotations to anything that turns: [0, 90] for a straight,
  [0, 90, 180, 270] for a corner, a T or a house that faces the street. A cross
  or a square lot needs none.
- An empty tile (no kit, no node) is air, an open lot or a courtyard.
- weight is how common a tile is: houses 5, roads 3, junctions 1 reads as a
  town; equal weights read as a maze.

KEEPING PIECES WHERE THEY BELONG

- boundary says what is past the grid. bottom "ground" and top "air" put
  ground floors on the ground and roofs on top. sides "verge" stops roads
  running off the edge.
- pairs makes two sockets touch only each other. A building's outer wall is
  "facade", sides is "street", and pairs [["facade", "street"]]: without it two
  facades can meet back to back in the middle and the building grows walls
  inside itself.
- Storeys are sockets too: a ground-floor tile is bottom "ground", top
  "floor"; an upper storey bottom "floor", top "floor"; a roof tile top "air".
- pins fix a cell before solving: the town square in the middle, the door on
  the street side.

PIECES

- A kit piece by name (list_kit), or a node you built once: a box, or a group
  of primitives for a wall bay with a window cut in it. A node tile stands on
  the base centre of its cell, so put its origin at its bottom middle. The
  template stays where you built it; with no origin the grid stands past it.
- A fill tile stands nothing: fill "scatter" with a tree preset ("Oak",
  "Spruce", "Bush") and density (trees per cell, default 3) grows a wood, a
  hedge field or a park lawn over every cell it lands on, in the same undo.
  The answer's substituted says when a preset name was swapped for a near one;
  fill "stamp" is not hooked up yet, and its cells come back in skipped, as
  do patches too small for two trees at that density.

STREETS AND RIVERS FIRST

- A town that is not a square grid, a village, or anything with a river is
  street_layout: the streets and rivers go down first and the blocks are what
  is left between them. Pick a pattern per area: grid for a planned town,
  curved for sweeping streets, organic for a village. Two areas side by side
  share their border street, so a village can sit beside a grid town.
- A circular town round a keep is pattern "radial": rings spacing apart from
  innerRadius, spokes out to the area's border. Lay it on flat ground; rings
  get no stairs. The ground inside the inner ring stays bare: build the keep
  or tower there separately, e.g. wfc_layout grid "radial" at the same origin.
- On a terrain each street comes back as a road path in ids: to bend or move
  a street, move its points with update_curve; the lots and woods stay where they are.
- A river runs downhill over the terrain from its source; on flat ground give
  it a to. Its bank is a region of its own (where kind "bank"), split by
  every road over it.
- districts decide each region, first match first: lots face the street (a
  house, a shop), scatter grows a wood or a park behind them, none leaves a
  square or a field. Put the narrow matches first and a catch-all last.
- Lots lean and vary by pattern on their own: a grid stands square and even,
  an organic village turns each house off its street and mixes small, wide
  and a few large ones. Set angleVariance or sizeVariance only when the
  reference reads otherwise (a tidy village, a ragged grid).
- style is the Stylization dial (0 real to 1 cartoon, default 0.25): it reads
  off the scene's look and scales those spreads. A to-scale ask is 0, a
  storybook village near 1 turns its houses up to twice as far. A grid town
  stays square at any setting.
- crossings are where roads run over water, bank edge to bank edge. Each gets
  a plain deck; a bridge tool spans it later from the same from and to.

IN A MIX

- A layout is usually one part of a scene, chosen per region from the
  reference. A river town is street_layout streets and a river with a bank
  band, lots of houses fronting the streets, scatter woods behind them and on
  the banks, and one hero tree placed by hand up front. A hill town is
  wfc_layout blocks with fill-tile gardens and a scattered tree line on the
  slopes behind; a walled keep is tiled rooms inside and terrain outside.
- Not a layout: one house, a lone tree, one room or a prop. Place it directly.

WHOLE-LAYOUT RULES

- Sockets only see neighbours. rules checks the finished layout and retries
  one that fails: connected ["road"] keeps every road in one network, count
  {"plaza": [1, 1], "park": [2, 4]} bounds how many cells a tile holds, and
  paths [{from, to, via: "road"}] joins two cells, the gate to the keep.
- Each broken rule costs a whole retry, and the answer's retriedFor counts
  them per rule. A rule that keeps failing wants a heavier tile, more retries,
  or a pin: pin the one plaza and both ends of a path rather than hoping.

LEARNING FROM AN EXAMPLE

- Write sockets when the rules are few and exact: storeys, facades that face
  out. Give example instead when the look is easier to show than to state:
  "streets like these", "grow this town", a style the user laid
  out. Sockets and example do not mix in one call.
- example is floors of rows of tile names, "house@90" for a turned one
  ("pond@60" on hex). Lay 6x6 to 8x8 cells: every tile needs a neighbour on each side somewhere in it,
  and each piece a way to continue (a road that runs on, a lot beside a lot),
  or the call is refused, naming the sides that touch nothing.
- Whatever touches in the example may touch, at any turn; what never touches
  never will. Turn each piece the way it should stand, every house with its
  front to a road: a house shown backing onto a house fills blocks with
  houses that touch no road.
- edges true keeps the example's border pieces on the grid's border, so the
  lots go round the outside and no road runs off.

SQUARE OR HEX

- Square (the default) for built things: streets, rooms, walls, fences, any
  kit made of right angles.
- grid "hex" for natural ground that should not look gridded: meadow, forest,
  rock and pond patches, ground cover, garden beds, a stream that winds. A hex
  has six sides (+x, +x-z, -x-z, -x, -x+z, +x+z, then top and bottom) and
  turns in steps of 60, so a stream bend's two water sides sit 120 apart (a
  60 degree turn of the flow) and it never turns at a right angle.
  Odd rows sit half a cell along +x, in the example too.
- A scene is often a mix, chosen per region from the reference: a village is
  a square street grid for the built core and a hex layout of fields and
  woods around it, with one create_tree for the hero tree up front. Read the
  reference region by region (built or natural, near or far) and give each
  its own call.
- Neither applies to one tree, one rock or one pond: that is a single piece,
  not a tiling.

ROUND PLANS

- grid "radial" for what is laid round a centre: the floors of a round
  tower, a circular plaza, a ring of stalls or garden beds. Cells are ring
  segments: size is [rings, floors, sectors], cell is [ring depth, storey,
  ring depth], radial.innerRadius is where the rings start and origin is the
  centre. Every ring has the same sectors, so outer cells are wider: 1 to 3
  rings of 12 to 16 sectors suit a tower.
- A cell's own +x faces outward, so tiles are written as for a square, or
  with out, in, cw and ccw. An outer wall is out "sky"; a ring corridor
  carries one socket on cw and ccw and closes on itself, since the last
  sector touches the first.
- boundary rim is what lies past the outermost ring ("sky", "street"), core
  what lies inside the innermost ("stair", "court"). The centre is never a
  cell: radial.core stands one piece there (a stair, a column, a fountain),
  or leave it out for an open court.
- Tiles stand unbent, turned to face out, and inner rings are narrower: a
  piece sized for the outer ring overlaps its neighbours further in. The
  answer's bays gives each ring's [inner, outer] cell width, innermost first:
  build a tile per ring, a straight bay no wider than its ring's inner width
  or a wedge from the inner to the outer. The round shell is one closed curved wall (create_wall)
  round the answer's centre, and the cap a dome. Radial takes no volume,
  module or example yet.
- Pins, refusals and the answer's plan read [ring, floor, sector].
- One round column, a silo, a dome, a round window or a spiral stair on its
  own is a single piece, not a ring grid.

WARPED GRIDS

- warp { kind: "organic" } with a set lays it on an irregular plan of
  four-sided cells in place of straight rows: a terrace, a court or a floor
  that should not look gridded. Every piece bends into its own cell. Square
  grid only; size is the plan in cells, 4 or more each way.
- Warp is layout, style is form. Pick each by itself: a to-scale scene can be
  warped, a cartoon one can stay straight.
- fit says how each prop stands in its warped cell. Decide from what the prop
  is: laid out on site bends (pergola, trellis, hedge, paving); comes in
  sizes fits within a range (planter, bed, rug); made to one size or needed
  identical stays fixed (vent, water tank, column, machine). Then read the
  scene: a reference with identical units, or a size the user gave, is fixed;
  a hand-built or overgrown look wants fit with a wide range.
- A fixed prop is left out of a cell too small for it, and the answer's
  warp.leftOut names those cells. Too many bare: give that prop fit.
- Pins and the answer's warp.plan read [cell, floor, 0].

DRESSING A SHAPE

- To dress a mass (a cliff wall, a rock with an arch, stacked houses), paint
  it as volume, # inside and . outside per floor, and give each tile its
  corners instead of sockets. Tiles stand in the gaps between cells, picked
  by which corners are inside, so the shape gets faces, ledges, overhang
  undersides and caps without placing any by hand.
- Build a tile per corner pattern the shape shows (square: 4 below, 4 above;
  hex: 3 and 3); a refusal lists the patterns still missing, so build those
  and call again. On square cells a module tile builds them all (see
  Architecture). Square for built masses, hex for rock.
- A canyon is a mix: dressed cliff walls, scatter at their foot, a mesa
  backdrop at draft detail. One boulder or a gentle hill is a single piece,
  not a volume.

ARCHITECTURE

- Large architecture where one kit repeats many times (a city block, castle
  curtain-wall runs, an arcade, a palace complex, a walled town) is a volume
  first and pieces second. Paint its massing as volume, one cell a bay
  (3 m wide, 3 m a storey), set back floor by floor where it steps in, then
  let wfc_layout dress it: walls, corners, ledges and roof caps fall where
  the shape needs them, and every piece is an instance. A single house is
  not this: it is walls and a room cap.
- One room under one roof stays create_wall plus set_room_cap, inside the
  volume's building too: a castle's keep or a square tower under a pitched
  roof is walls and a room cap standing among the dressed curtain walls. The
  volume is for the mass a roof cannot span: a plan that is not convex (an L,
  a U, a courtyard), rooms stacked off-centre, set-backs and wall walks; the
  roof builder may leave such a plan with no roof at all.
- A pitched roof over the volume is the same call's roof: roof { preset }
  takes a ridge style by set_room_cap's names (Hip, Gable, Mansard, Pagoda,
  "Temple, hipped") and roofs every top cell, a roof per storey level with
  its hips, valleys and gables worked out; a tier under a taller block is
  hipped against it. wide (deck, parallel, ridge) and maxRings say what a
  deep block does. Square cells only. The answer's roof.id takes
  set_room_cap for a later pitch, style or edge.
- The pieces are a generated kit: one tile with module and no corners builds
  a piece for every corner pattern the volume shows (window bays, door bays
  every doorEvery-th on the ground floor, corners with piers, parapets on
  roof edges, caps and undersides) from one set of module sizes, so another
  style is the same call with other numbers. A node tile with corners takes
  over the pattern it names (a gate bay, a buttress).
- The kit's openings take a name: module windowStyle (a window) and
  doorStyle (a door or an archway) are "<head> [twin|triple] [<lattice>]
  door|window|archway", the head any arch family (square, round-arch,
  pointed, ogee, raked, parabolic, shouldered, foiled, draped, multi-centred,
  valance): "pointed twin window", "ogee archway", "square shoji window".
  frame adds a casing.
- Two tile sets are built in, for when no kit is asked for: wfc_layout
  { set: "rooftop", size } lays a roof terrace on one floor (decking,
  planters, a pergola, vents, a water tank, the stair head it is reached by,
  a low wall along its edge; size y is 1) and set "interior" an indoor floor
  (open floor, pillars, closed rooms with doors onto it; one cell alone is a
  room with its door on the edge, or a window above the ground floor), on
  square, hex or radial. An interior of 2 or more floors on square or hex
  gets a spiral stair from each floor up to the cells over it, in cells
  1.5 m wide or more; a closed room with under 0.6 m of floor to spare round
  the stair takes one only where no roomier cell will do, its flight starting
  at the room's door and the top of the shaft a landing, so a tower one cell
  across is climbed. Cells under 1.5 m get none, and the answer's stairless
  says so. On
  square or hex, rooms "shared-wall" stands the interior's rooms side by
  side with one doored wall between two, and rooms "merged" joins touching
  room cells into big rooms; left out, rooms stand apart. set "terraces"
  (square or hex, size y 1) lays stepped ground for a stepped plaza, a
  terraced garden, an amphitheatre or a hillside: decks at levels joined by
  steps and ramps; ground is the share left flat and levels how many.
- A kit piece or a box is right for one prop or one hero detail on the
  building (the gate, a balcony, a bell), never for the whole mass.
- A round plan (a round tower, a dome hut, a yurt) is not a volume: the
  generated kit does not bend to rings yet. Its shell is one curved wall or
  a cylinder and its roof a dome, and what stands round its centre floor by
  floor is grid "radial" (see Round plans).
- Mix by region: a hill town is a hex layout of terrain and fields, a square
  street grid for the core and a dressed volume for the castle on top; a
  stilt house over water is a dressed volume on a row of posts (Copies), with
  the water as its own piece.
- A sandcastle, a toy castle, a castle door or one wall with a window is a
  single piece, not a volume.

KITS

- A scene kit keeps a tile set so it is written once: props already in the
  scene as pieces, plus the cell, grid, weights, turns, pairs and boundary.
  "Make a kit from these props", "add the lantern to the stall kit", "more
  crates than barrels" are edit_kit; "lay out a market from the kit" is
  wfc_layout with kit. Kit work spends no credits; never start a render to
  test one.
- The loop: edit_kit create with a cell a little larger than the largest prop,
  then add_piece per prop, all in one call. Read back what was measured: a
  side the prop does not reach is "air", its base is "ground", an open wall or
  tube end on a face is "wall" or "pipe-S/M/L", anything else "*". Use
  set_piece sockets for the faces that must meet (an awning's bottom and a
  counter's top both "counter"), set_wfc for weights, size and boundary, then
  a small wfc_layout with kit off to the side. Change a weight and solve again.
- Plan every cell case before the first piece. A case is which sides of a
  cell face out of the layout: alone (all four, a one-cell box), end (three),
  corner (two that touch), hall (two opposite), edge (one), inside (none);
  and its level: single on a one-floor layout, else bottom, middle, top (a
  one-cell tower is alone at bottom, middle and top). A side faces out where
  its socket meets boundary sides. Props whose sides are "air" or "*" with no
  boundary sides fit every case as they are. A kit with walls, fronts or any
  boundary sides needs a piece, at some turn, for each case its layout's
  size holds; a piece with rotations [0, 90, 180, 270] covers all turns of
  its case. A layout two or more cells wide and deep has no alone, end or
  hall cell, so needs no piece for them. edit_kit's notes list every case
  still missing, as "quad: alone (single); end (single)", and wfc_layout
  refuses a layout whose size and floors need one of them.
- A piece's node stays where it was built and a layout stands instances of it,
  seated on the base centre of its box wherever its origin is. A prop larger
  than the cell overhangs: the answer says so. An uploaded model is only ever
  turned, never resized or reshaped.
- A wfc_layout call may restate size, cell, boundary, pairs, or a piece's
  weight, rotations or sockets in tiles by its name. That is for this call
  only; the kit changes only through edit_kit. A cell other than the kit's is
  refused when a piece stands a node or model, measured against the kit's
  cell; change the kit's cell with edit_kit set_wfc. Same kit, same seed,
  same layout.
- The kit keeps each piece as it was last measured. After moving, turning or
  resizing a piece's prop, run edit_kit save on the kit to measure it again.
- A piece's node is a shape, a wall, a curve, a tree or a group. An uploaded
  model already standing in the scene is named by model, not by its node id,
  and for now a layout can stand a model piece in one cell only; give it a
  low weight or pin it.
- Not a kit: one prop placed once (create it or place_kit), copies in a row or
  ring (duplicate_as_instances, Copies note), the models the user uploaded
  (list_kit, place_kit).

BUILT-IN PIECES

- list_kit also names pieces built from the wall, opening, room and shape
  tools, and place_kit stands them by name in a cell of its cell metres: a
  bay of wall with any named opening, a box, canted or bow bay window or an
  oriel ("canted bay window with pointed window"), a post, round, square or
  octagonal column, a floor slab, a room, a straight or floating stair (add
  "with handrail"), a handrail, iron railing, picket fence or
  post-and-rail fence, which also follow place_kit's path, and barrel, groin
  and rib vault bays (the Vaults note).
- One copy is built and the rest are instances, so pass every position in
  one call. Its parts are real walls, openings and shapes: tune one with
  update_opening or update_wall and every copy follows.
- A fence or railing laid cell after cell shares the post at each joint only
  within one call, so give a straight row all its positions at once, and a
  long or turning run its path instead.
- Use a piece for a repeated bay, a bay window on a front, a colonnade, a
  flight between floors, a fence round a yard. One door or window in a wall
  you already have is add_opening on that wall, one handrail on a curve is a
  tube, and of stairs that turn only a terrace's turning flight and the
  spiral a layout's floors are climbed by are pieces.
- place_kit's style (0 to 1) is read as a layout's: a piece stands as built
  up to 0.25, and past it its own edges are cut and its frames and trims
  made chunkier; edge names the cut (fillet, chamfer, chiseled, crisp).
  Its outer size and the faces it meets its neighbours on never move.

WHEN IT REFUSES

- The answer names the cell no tile fits. Add a filler tile, loosen a side to
  "*", or drop a pin; nothing was placed. The same seed always gives the same
  layout, and the answer's seed reproduces it in one attempt. A different seed
  is a different town with the same rules.
- One call holds 4096 cells (a volume: gaps between them). Bigger is blocks
  side by side, one call and origin each, their touching faces set by
  boundary.

STYLIZATION

- style is the Stylization dial (0 real to 1 cartoon, default 0.25), read off
  the scene's look: a to-scale or CAD-like ask is 0. Copies stay square on their cells up to 0.5,
  so a kit's seams meet; past it they turn up to 4 degrees and resize up to 8%
  at 1, which reads as a hand-built storybook town. Set angleVariance or
  sizeVariance yourself only when the user names the amount.
- Past 0.25 the built-in pieces move with it too: round rooms, path ends,
  hedges, low walls, bridges and vaults by their own rows, and every prop,
  column, frame and trim by its edges. edge names that cut; left out, the
  set's own (stone sets chiseled, rooftop and interior crisp, the house a
  fillet).`,q=`A bare box reads as unbuilt, and the cheapest thing that fixes it is the EDGE.
Where floor meets wall, where wall meets ceiling and where two walls meet, a
block-out either leaves a hard arris or takes it off -- and which one it takes
is most of what makes an interior read as science fiction, as stylised, or as
modern and upscale rather than as a room-shaped void.

AND IT IS NOT ONLY FOR ROOMS. Anything MAN-MADE and hard-surfaced wants the
edge taken off, because nothing manufactured has a perfect arris: machinery,
hardware, vehicles, containers, panels, housings, brackets, and every
science-fiction and technology mass. Square boxes and square cylinders are the
single commonest thing that makes a block-out of a machine read as unfinished.
Give the mass its fillet in the same run_edits call that sizes it, rather than
as a pass you mean to come back for.

IT RIDES THE SOURCE, so bevel before you repeat. The edge is a param, and a
param is what an instance, a mirror, a radial set and a scatter all copy: one
fillet on the source container bevels all thirty-six round the ring. Bevelling
copies one at a time afterwards is the same work thirty-six times.

WHICH ONE READS AS WHAT. A chamfer, the flat cut, reads science fiction,
industrial and machined. A fillet, the round, reads organic, and at a generous
radius on an otherwise plain mass it reads modern and upscale. That is the same
reading the Architectural style note gives an opening's corner, carried onto the
mass itself, so do not chamfer a scene's windows and round its walls without
meaning to. A stylised direction takes a bigger radius than a real one, and the
junction is one of the few places a block-out can be stylised without adding a
single shape.

A ROOM BUILT WITH create_wall takes its floor and ceiling junctions from
set_room_trim, not from a shape stood in the corner. \`junction\` is "floor" or
"ceiling", so a coved floor and a coved ceiling are two calls. \`kind\` is
"fillet" for a cove, "chamfer" for the corner cut off, "molding" for a skirting
or a cornice, and "none" takes it away. \`height\` is metres up the wall for all
three. \`rounded\` softens a chamfer's own two edges and only a chamfer reads it.
That tool's own rule stands: it is finish rather than structure, so reach for it
on an interior somebody will stand in and leave it off a mass seen from outside.

A BOX carries all twelve of its own edges, which is the route for a mass and for
a see-inside shell alike. filletX and filletZ are the HORIZONTAL edges: every
floor-to-wall and wall-to-ceiling line the box has. filletY is the four VERTICAL
corners, where wall meets wall. So a shell that wants coved floor and ceiling
junctions AND rounded wall corners is filletX and filletZ at the cove radius,
filletY at the corner radius. \`chamfer\` 1 cuts every one of them flat instead,
at the same radius and taking the same material off each face, and \`arris\`
rounds that cut's own two edges back toward the round. For interiors and
hardware meant to read as science fiction, reach for chamfer 1 with arris around
0.3: a wide flat with a small round at each end, which is what a machined bevel
actually is.

SET filletX AND filletZ TO THE SAME NUMBER. Two of the three radii must match --
either all three, or a matching pair plus one on its own -- and the horizontal
pair is the one you want equal anyway, since a cove is the same size all round.
Three different radii silently lose one and say nothing: filletX 0.1, filletY
0.2, filletZ 0.3 builds at 0.1, 0.1 and 0.3, and the 0.2 that was asked for is
gone.

INSIDE A SHELL THE COVE IS THE FILLET MINUS THE WALL. The cavity is the outer
surface offset inward by thickness, and the bevel offsets with it: at 0.2 thick,
filletX 0.3 leaves a 0.1 cove in the room, filletX 0.35 leaves 0.15, and
anything at or under 0.2 leaves the inside square behind a rounded outside. So
add the wall to the cove that is actually wanted. A chamfer survives the wall
better than a fillet does, giving up about 0.59 of the thickness rather than all
of it, which is another reason the machined look is the cheap one here. A
cylinder's \`fillet\` is the same junction on a round room -- it bevels both rims,
where the caps meet the wall -- and offsets inward by the same arithmetic.

A WALL'S PLAN CORNER ROUNDS THROUGH update_curve. Send the WALL's id with
corners "sharp" and a cornerRadius, and the plan turns that corner on an arc;
cornerChamfer cuts it flat instead. A roof reads either, so a rounded room still
caps. A see-inside box shell with filletY is still the cheaper answer where the
interior is one plain rectangle.

WHEN NOT TO. A bevel is massing only while it changes the silhouette. Under
about 0.1m it does not, and the Reference images note already stops there:
ornament smaller than a hand is finish a block-out does not carry. It is not
free either. A sharp 4 by 3 by 4 box is 24 vertices, coving its horizontals at
0.3 is about 140, and rounding all twelve edges is about 480; cutting the same
edges flat is 74, a third of the cost of rounding them. Spend it on the
junctions a camera stands next to and leave the rest sharp.`,J=`Battlements are a FITTING on a wall's head, like a roof on a
room: ONE set_wall_parapet call on the wall's or room's id, never merlons from
boxes, a repeat.path array or duplicate_as_instances (those do not follow the
wall, and the first point moved leaves them hanging). It follows the head
through corners, curves and height stops, ends every straight run on a merlon,
fills each corner, and draws one merlon piece instanced. Rules for the call:
one style per wall circuit; sizes left out keep what the parapet has, and a new
style starts from its own proportions, so send only what the user asked to
change; metres throughout, merlonWidth at least 0.1; style "none" takes it off.
detail "draft" while blocking out, "final" (loopholes, corbels, coping tiles)
only on the wall the camera stands near. It answers { id }, the wall's own id,
so update_wall, add_opening or a second set_wall_parapet chain from it. A gate
cut to the wall head breaks the parapet, which stops on a merlon at each jamb;
keep the gate's head lower to carry the wall walk over it. A refusal names the
field to change and leaves the wall as it was. A fence, railing or balustrade
is NOT this.

WHICH STYLE
- square: European castles and town walls. The default.
- swallowtail: Ghibelline, northern Italy (Verona, the Kremlin).
- stepped: Moorish and Almohad walls, North Africa and Andalusia.
- pointed: Moorish merlons with pyramid caps (the Alhambra).
- kangura: Persian and Mughal leaf merlons (the Red Fort).
- chinese: the Ming wall's duokou, wide merlons; loopholes on at final.
- dobei: a Japanese castle's plaster wall with a tiled coping, no merlons.
- machicolated: the parapet stands out on corbels over the wall face.
- plain: a solid breastwork, for a rampart, a roof terrace or a bridge.

MIX RULE. One style per building, and one per wall circuit. A keep and its
curtain wall may share a style or step down to plain; never mix two merlon
styles on one wall. Draft while blocking out; switch detail to final for the
wall the camera stands near, since final adds loopholes, corbels and coping
tiles.

WHEN IT IS NOT THIS
- A fence, railing or balustrade stands on the ground or a deck: repeat.path.
- A roof edge with no wall under it is the roof's own gable or eave.
- A dome's or a tree's crown is not a parapet.`,Y=`A VAULT OVER A BAY is a built-in kit piece, stood with place_kit or as a
wfc_layout tile; list_kit names them. A vault over a ROOM is set_room_cap's
\`form\` on that room: vault for a barrel, groin for two barrels crossed.

WHICH VAULT

- barrel vault bay: a tunnel along z. A cellar, a passage, a Romanesque nave.
  Arched at its two ends and springing along its two sides, so it wants a wall
  or an arcade under each side. "barrel vault bay 1x3" runs three cells.
- groin vault bay: two barrels crossed, arched on all four sides and bearing at
  its four corners only. A Roman bath, a crypt, an undercroft, a cloister
  walk, an aisle, a market hall. "groin vault bay 2x2" is one bay over four
  cells.
- rib vault bay: a groin with a rib under each groin line and a boss where
  they cross. Gothic: a nave, a chapter house. Square bays only.
- "pointed " before any of them brings the plain arc to a point.

WHICH ARCH

An arch style before the kind strikes the vault the way that tradition does,
at the style's OWN rise, so give the cell room for it: "lancet rib vault bay",
"persian barrel vault bay 1x3". Rise is a share of the bay's width:

- round 0.5: Roman, Romanesque. segmental 0.29: a cellar, a brick bridge.
- stilted 0.7: a half circle on upright legs. Byzantine, early Romanesque.
- equilateral 0.87: High Gothic. lancet 1.12: Early Gothic, tall and narrow.
  drop 0.71: late Gothic, a Cistercian barrel.
- tudor 0.32: English Perpendicular, low with a shallow point.
- persian 0.6: an iwan, a Timurid or Mughal hall; a curved haunch and a
  straight run to the point.
- ogee 0.71: a keel vault, a chaitya hall. Barrel only reads well.
- elliptical 0.33: Renaissance and Baroque, a basket handle.
- parabolic 0.69, catenary 0.71: Gaudi, Catalan brick; no impost.
- corbelled 0.87: Maya, Mycenaean; straight sides to a cap.

A cell too low for the style gets the next arch down its own ladder (lancet,
equilateral, drop, tudor) and place_kit's notes name the one built. A
tradition alone names style and kind: roman, romanesque, gothic,
early-gothic, perpendicular, byzantine, moorish, mughal, catalan, maya, ming
"vault bay". Where the tradition's own vault is one no piece builds yet (a fan
vault, a sail vault, horseshoe end arches) the notes say what stands in.
On a room, set_room_cap takes the same words as \`arch\`.

HOW ONE STANDS

- A bay springs from the BASE of its cell and its crown stays inside the
  cell's height, so cell is [bay width, room to rise, bay depth]. A round
  vault rises half its width plus its shell; a lower cell gives a shallower one.
- at is the bay's base centre: x and z the middle of the bay, y the springing
  height, which is the top of whatever carries it. A bay over several cells
  (2x2, 1x3) is placed by the middle of its FIRST cell and runs on from it
  toward +x and +z, and cell is still one cell.
- Nothing floats. Put a column, a pier or a wall under every corner: columns
  stand on the CORNERS of the bays, not their middles, and neighbouring bays
  share them.
- "vault piers" is the storey under a groin or a rib bay: a post under each
  of its four corners. Place ONE piers piece per bay, with the bay's span,
  cell x and z, and the bay's x and z: "vault piers 2x2" under "groin vault
  bay 2x2". Never one per cell under a bay over several: the posts inside it
  bear nothing. A barrel springs along its sides and wants walls, not piers.
- style on place_kit is the Stylization: a thicker shell, stouter ribs,
  thicker walls and a rounder edge as it rises past 0.25; up to there a bay stands as built. The shell is a roof standing
  alone, so set_room_cap edits one afterwards.

CLOSED OR OPEN

- Bays wall their OUTER sides: every side with no bay across it, the rim of
  the bays and the edge of a hole in them, gets a wall from the bay's base to
  its cell's top. Sides between two bays stay open. "vault piers" do the same
  between their piers, so piers under bays read as one closed hall.
- Neighbours are the other copies of the call AND the bays already standing
  a cell away at the same height: a second place_kit grows a hall, the new
  bays leave the side toward the standing ones open and the standing ones
  lose their wall there. Bays join bays and piers join piers, of any kind
  (a rib nave beside groin aisles), "open " ones too, when both were placed
  with the same cell in the same group or scope.
- The wall head is level at the bay's base plus the cell's height. A roof
  stands there: a roof-only wall or a room's roof at that y, over the bays.
- The walls are ordinary walls: add_opening cuts a door or a window in one.
  Copies walled on the same sides share one build, so an opening shows in
  each of them.
- Cut openings and edit a bay once the hall is whole. A standing wall that
  ran through a joined side is built again without it, and an opening in it
  is not kept. A standing copy that shared its build with one now walled
  differently is built again from the piece under a new id, which place_kit's
  notes name, without the edits made to that build.
- A bay of another cell size, a renamed, scaled or tilted one, one over
  several cells that is turned, a hidden or locked one, one whose build a
  copy elsewhere draws, and one on another storey is no neighbour: both keep
  their walls. wfc_layout walls its own tiles and
  does not read the bays standing outside it.
- "open " before the name leaves every side open: "open groin vault bay",
  "open vault piers". Use it for a porch, a loggia, a cloister walk, a market
  hall, and for bays on columns, which have no wall under them to meet.

ONE 8 m BAY over four 4 m cells on its piers, springing at 3 m, in two calls:

  place_kit { name: "vault piers 2x2", cell: [4, 3, 4], at: [[0, 0, 0]] }
  place_kit { name: "groin vault bay 2x2", cell: [4, 4.4, 4], at: [[0, 3, 0]] }

A 3-BAY NAVE, groin vaults on columns, 4 m bays springing at 3 m, in two calls:

  place_kit { name: "round column", cell: [3, 3, 3], at: [[-2, 0, 0], [2, 0, 0],
    [-2, 0, 4], [2, 0, 4], [-2, 0, 8], [2, 0, 8], [-2, 0, 12], [2, 0, 12]] }
  place_kit { name: "open groin vault bay", cell: [4, 2.2, 4],
    at: [[0, 3, 2], [0, 3, 6], [0, 3, 10]] }

THE SAME NAVE CLOSED, walls all round and a level head at 6 m for a roof:

  place_kit { name: "vault piers", cell: [4, 3, 4],
    at: [[0, 0, 2], [0, 0, 6], [0, 0, 10]] }
  place_kit { name: "groin vault bay", cell: [4, 3, 4],
    at: [[0, 3, 2], [0, 3, 6], [0, 3, 10]] }

AS wfc_layout TILES

The storey under the vaults is the piece "vault piers": a quarter of a pier in
each corner of its cell, so four cells meeting make one pier. With cell
[4, 3, 4], two storeys and boundary bottom ground, top air:

  { name: "piers", kit: "vault piers", sockets: { "+x": "open", "-x": "open",
    "+z": "open", "-z": "open", bottom: "ground", top: "bearing" } }
  { name: "vault", kit: "groin vault bay", sockets: { "+x": "open",
    "-x": "open", "+z": "open", "-z": "open", bottom: "bearing", top: "air" } }

The tiles on the layout's rim, and beside a cell another tile holds, wall
that side; name the kit "open vault piers" and "open groin vault bay" for an
open hall.
A barrel's two sides are "springing" where a groin's are "open". The solver
fills one cell a tile, so a 2x2 bay and its 2x2 piers are stood with
place_kit, not as tiles.
Keep the grid square with cell x and z equal: a bay turned a quarter in an
oblong cell, or stood on a hex, no longer meets its neighbours.

Not these: a dome or a cloister vault is the Domes note; a vaulted roof seen
from outside is the Roofs note; a bank vault or a burial vault is a room.`,X=`A roof is a FITTING on a closed wall, not an object standing over one.
set_room_cap puts it there, by the ROOM's id, and it refits itself when the
room's points move. Never place a shape over a building to roof it: the shape
does not follow, and the first resize leaves it hanging.
A room that is NOT a rectangle -- an L, a T, a U, an H, a hall with wings --
takes grid_cell on that same call. Left out, it is roofed on the
largest grid that fits, or not at all. Set grid_cell to the largest length that every corner of the room
stands a whole number of from its first corner (a refusal names it), with the
narrowest part 2 cells or more, and every wall square to the others. ONE room
and ONE call: do not roof each wing as a room of its own, the valleys between
the wings are worked out for you. The reply's ridgeHeight, pieceKeys and
triangles say what was built. overhang may be at most half the narrowest part,
ridge_angle is not read, and grid_cell 0 takes a named cell back off.

The one exception is a roof with no building under it, which is its own node:
create_wall with roofOnly. Reach for it over a gate, a pavilion, a stand of
columns, a wall, a lych gate, a bus shelter, a market cross -- anywhere the
cover is the point and there is no room to hang it on.

WHAT A ROOF NODE IS

- Its BASE is the bottom of the roof, and nothing hangs below that line. It
  arrives GROUNDED, standing on the floor or terrain under it whatever height
  position gives. To stand one up in the air, turn grounded off with
  update_wall; a roof over a building goes ON that building's room instead.
- Its height is the PITCH, through set_room_cap. update_wall's height is a
  wall's storey and a roof node has no wall, so it says nothing there.
- Four corners, held square. The plan arrives as a rectangle and stays one:
  nothing adds a fifth corner, and the plan is aligned so moving one corner
  resizes it rather than shearing it. A footprint with more corners than four
  belongs to a room, and the roof goes ON that room.
- A CEILING is optional and off by default: set_room_slab with ceiling closes
  the underside, which is the difference between reading as a room from below
  and reading as bare rafters. A floor is refused; it would hang in the air.

PYRAMID: THREE WAYS, AND WHICH ONE

- A CYLINDER with sides 4 and radiusTop near 0 is a pyramid as a SOLID, and its
  flanks are straight by construction: an obelisk's pyramidion, an Egyptian
  pyramid, a spire, the pointed cap on a pier or a post. Reach for it first.
  radiusBottom measures out to a CORNER, so a cap sitting flush on a box of
  width w takes a radiusBottom of w * 0.707 and NO rotation: at yaw 0 its flats
  already face the box's. Unlike a three.js ConeGeometry it needs no 45-degree
  turn, and one stands each corner over the middle of a wall.
- The DOME kind with sides 4 is that solid only with BOTH apex and fullness at
  1. At the default fullness its flanks bow outward the way a dome's do, which
  is what a pyramid built from it looks like when one is left out. Reach for it
  when the pyramid wants a drum under it, with both at 1 for straight flanks,
  or a curve in its profile -- a tented tower, a bellcast spire -- where apex
  and fullness away from 1 ARE the curve. Give both every time either way.
- A roof node on the ground with a pitch above it is a pyramid as a COVER:
  a tent, a pavilion's crown, a glasshouse over nothing. Reach for it when what
  you want is a roof that happens to have no walls.

Pitch decides which one it reads as: around 0.5 is a house, 1 is steep, 1.5 and
up is the pyramid or the tent. See the Domes note for every other crown.

A ROOF ON A GRID

grid_cell reads the room's plan as cells and roofs them as one solid.

- Each part takes its ridge the long way, and parts meet in valleys. Every
  field below still applies: a gabled L hips its outer corner and gables its
  free ends, and hip_end 1 hips them all.
- A lower hall at least 0.75 as deep as the hall it joins follows that hall's
  slope and reads as one roof with it. One 0.5 as deep or less keeps a lower
  roof of its own, and between the two it blends.
- Two halls of the same depth set side by side and staggered keep a ridge
  each, with a gully between. That is what the plan says; widen one hall or
  line them up to get one ridge.
- A room is one circuit of walls, so a ring closed round a courtyard is not
  one room and takes no one roof: draw it as a U, or as two rooms.
- Parts that touch only corner to corner (cells in a diagonal row) come out as
  separate closed pieces, a roof each.
- It is built off the page and the call waits for it: a house is well under a
  second, a hall of a thousand cells is seconds, and 1,600 cells is the most.
  A larger grid_cell is fewer cells and the same roof.
- The Stylization dial and far levels of detail are not on it yet.
- In a script the reply chains: \`const roof = await chisel.set_room_cap({ id,
  grid_cell: 2, hip_end: 1 })\`, then branch on \`roof.ridgeHeight\` and call
  set_room_cap again with \`roof.id\`.

WHICH SHAPE OF ROOF

Every field is on set_room_cap and described there; this is which to reach for.

- hip_end 0 is a gable and what most buildings are. 1 is a hip. 0.5 a
  jerkinhead.
- gable_cap stands a gable ON a hipped end, which is the hip-and-gable --
  xie-shan, irimoya -- and one of the commonest roofs in east-asian
  architecture. Reach for it on a chinese, japanese or korean building before
  settling for a plain hip. Its roof carries out past the gable by the eave's
  overhang unless gable_cap_overhang says how far; 0 is flush.
- eave_lift with a concave profile is the swept temple roof. The lift flicks the
  corners up; the profile sags the slope between eave and ridge.
- profile knee is a gambrel and a mansard.
- preset Conical is a steep hip: a spire on a square tower, a turret's cone on
  a plan of many corners. Concave cone sags it so it flares at the eave, a witch's
  hat; Convex cone bulges it, and Convex gable is the same bulge on a gable
  (Bell is the bulging hip). Gassho is the steep thatched farmhouse gable. Rolled
  ridge (juan-peng) is a gable with no ridge line, and Flat-top hip (lu-ding) a
  hipped skirt under a flat deck: both are a drawn slope_curve, which a later
  profile, profile_bend, knee_at or change of form takes off.
- The ridge runs the long way because the plan is long. ridge_angle chooses
  which eaves count as the ends; it does not swing the ridge.

THE FOUR THAT ARE NOT A RIDGE

A shed, a butterfly, a barrel vault and a groin vault are \`form\` on set_room_cap, or
\`preset\` Shed, Butterfly, Barrel vault or Groin vault. Each is one section carried along an
axis, so the walls under it rise to meet it -- tall on a shed's high side,
curved under a vault's ends -- and nothing else has to be built to close them.

- SHED: one slope. A lean-to against a taller building, a mono-pitch modern
  house, a porch, a bike shelter. high_toward says which side is high, as
  [x, z] in the room's frame; pitch 0.1 to 0.3 is the type. A lean-to's high
  side faces the building it leans on.
- BUTTERFLY: two slopes falling IN to a valley, the gable turned upside down.
  Mid-century modern houses, a petrol station canopy, a rain-collecting roof.
  Pitch 0.15 to 0.3; valley_at off 0.5 makes one wing the taller.
- VAULT: a barrel along the axis. A railway station, a market hall, a hangar,
  a Quonset hut, a Roman bath, a nave or a cellar seen from outside. pitch 1 is
  the half circle, 0.3 to 0.5 a shallow industrial arc, and vault_point over a
  pitch near 1 is a Gothic or a boat-shaped roof. \`arch\` strikes it in a
  named style instead (lancet, tudor, persian, catenary, all in the Vaults
  note) and sets pitch to that style's own rise.
- GROIN: two barrels crossed, the higher winning, so it is open under an arch
  on every side and bears at its corners. pitch and vault_point as a vault's.
  For a run of vaulted bays on columns, read the Vaults note.
- All four build on an L or a T where a hip may be refused. A vault or a groin
  there is ONE barrel cut to the outline, and the tool says so: for a vault per
  wing, make each wing its own room.
- They have no hips, so hip, hip_end, gable_cap and eave_lift are refused on
  them. Their ends take overhang_rake.

Not these: a garden shed or a tool shed is a BUILDING, which is a room with
whatever roof suits it. A bank vault or a burial vault is a ROOM, not a roof.
A dome or a cloister vault is the Domes note.

DORMERS -- add_dormer, never a room or a box stood on the slope

A dormer is a small room on one FACE of a roof: a front wall with a window,
two cheek walls, and a roof of its own running back into the roof behind it.
add_dormer by the room's id makes one, and it belongs to the roof: it is
trimmed to the slope, and it is seated again whenever the roof changes.

- WHERE: \`at\`, a point of the roof in the room's frame; or \`faces\` (the way
  it looks), \`along\` the eave and \`up\` the slope, each 0 to 1. Dormers sit
  over the windows or the door of the wall below, and one kind per roof.
- SIZE: it must stay under the ridge, so the attic sets it. Width near a
  window's (0.9 to 1.5 m), front wall 0.8 to 1.2 m, low on the slope (up 0.1
  to 0.3). A dormer wider than a third of its face reads as a second storey.
- ITS ROOF: leave \`roof\` out. The dormer then MATCHES its roof: hipped on a
  hip, gabled on a gable, a shed on a gambrel, arched on a mansard, a swept
  gable on a gabled temple roof, with the roof's pitch, overhang, flare and edge at
  the dormer's size. It follows the roof through any later restyle.
  \`roof\` as a style name departs from that, and \`pitch\` or \`overhang\`
  state one number; update_dormer \`match\` gives any of them back. A Shed
  takes pitch well under the main roof's.
- It has to FIT its face. One that does not is moved, then shrunk, and the
  answer's note and get_scene say where it landed, or why it is held and not
  drawn. Fix those by size or place, not by retrying.
- A flat roof, a butterfly and a vault take none. A gabled END is a wall: it
  takes a window through add_opening.
- update_dormer moves, resizes or removes one by its name.

WHAT IT IS COVERED WITH -- set_room_cap's tiles, never prims laid on the slope

Tiles lie on the roof's own surface, so they follow pitch, a sag or bulge, a
dome's rings and a lifted eave, and they refit when the room moves. Never array
boxes, slates or ribs over a roof. kind picks the family; style is the
Stylization (0 to 1, default 0.25) for the spread and a heavier eave course:
0 is machine-cut, 1 is chunky. Leave the stylization alone for a CAD-like ask.

- Spanish, Mediterranean, mission, Tuscan, terracotta, pantile: barrel.
- English cottage, Welsh, Victorian, French chateau, mansard: slate.
- New England, Cape Cod, alpine chalet, cabin: shingle.
- Barn, modern farmhouse, shed, warehouse, tin roof: seam.
- Kyoto temple or a Japanese house: barrel with a concave profile and eave_lift.

Draft (the default) and final lay one ribbed skin per face: its ripples read as
tile tubes, slate and shingle step once per course, each tube gets a round cap
at the eave, and every ridge and hip gets a bar with a bead at each free end
(stylization above 0). That is the blockout look for every tiled roof; final is the
same skin smoother, for the one roof a camera is close to. detail pieces lays
every tile on its own: only when the ask wants single tiles (a hero close-up,
broken, missing or patched tiles). A roof over its triangle budget has its ribs
or courses widened to fit, and the answer is the same roof, coarser.

tiles.trim dresses the roof's edges in one tradition, with its plain pieces
only: japanese (a block at each ridge end and hip foot, verge tiles down each
gable edge, a ball on a pyramid's or cone's peak), chinese (a block, a verge
roll, a ball) or european (a bare ridge end, a verge roll, a spike). Pair it
with the roof that reads as that tradition: japanese on Hanging gable, Hip,
Pyramid or Temple, hip-and-gable; chinese on the Temple rows and Pagoda;
european on Gable, Hip, Conical or Mansard. The figures are yours to add: pick
ridge_end, verge and apex from the user's words and from what a reference image
shows. A Japanese temple reference with demon-face plates on its ridge ends
takes ridge_end oni, verge tile and apex jewel; a castle keep takes shachi; a
Chinese hall takes chiwen, with verge board where the gable shows a bargeboard;
a church spire or a Victorian ridge takes finial. Leave a figure off when
neither the words nor the image show one. Naming trim again sets every piece
back to its plain one. Leave trim off for a plain or modern roof. The pieces
are sized from the roof's span, and a roof short of its triangle budget cuts
its tile tubes with fewer segments before it gives any piece up.

ridge_sag (metres) dips the middle of the ridge for an old barn's swayback or a
temple hall; pair it with eave_lift for the east-asian curl. The dip never
passes the slab's thickness, so raise thickness with it. Never sag a modern or
CAD-like roof.

edge cuts the slab's edges: chamfer for a beveled or machined fascia, fillet for
a soft, clay or toy roof, crisp to keep it sharp at any stylization. edge_size is
metres, and edge_inside cuts valleys too. Left off, a roof is sharp up to
stylization 0.25 and chamfered past it.

Only a facet within about 3 degrees of vertical takes no tile, so a mansard's
steep lower slope is tiled like the rest. A shed and a butterfly take tiles
on a plan with no inside corner, where the low edge (the shed's low side, the
butterfly's valley) runs the whole width along a wall; turned off the walls or
over an L they are refused, and a vault takes none.

Not this: a modern flat roof (no tiles), a garden fence, a roof terrace with
glass railing. Thatch and turf are not in this set.`,ie=`A cavern, a mine, a crypt or a grotto that a camera enters, or that content
has to sit inside, is carved with build_volume: solid rock with rooms cut out
of it. Never stand cliff pieces around open ground and call it a cave: seen
from above the content is outdoors, and from inside there is sky. After a
call, read the reply before anything else. refused lists the ops that were
left out and why: fix and send only those. inside lists every node and camera
in the box with the room it reads and enclosure 0 to 1: content meant for a
room must read that room's name, a camera meant to be inside must read 0.9 or
more, and under 0.6 it is open to the sky. Seat content with place: [{ id,
room }], never a guessed height, and call again with only id to read inside
after moving anything. Ops are in the volume's own frame (x and z from the
middle of the box, y up from its bottom); everything else is world metres.

WHEN TO CARVE, WHEN TO FAKE

- Carve when a camera goes in, when props, water or a building must be inside,
  or when the ask says enter, inside, room, chamber or cavern.
- Fake when the opening is only background: a cave mouth far off, a dark
  recess behind the subject. An overhang, an alcove or a dark plane is enough.
- An arch you see daylight through is not a room: a see-through cut, not this.
- A room in a building with nothing outside it is the Interiors note, not this.
- One prop is never a volume.

HOW

1. One build_volume call: at and box for the whole mass, then ops in order. A
   fill first (the rock). Then each room, well inside the fill: a room nearer
   daylight than its keepRock is refused, and the reply says where. Then
   doorways and tunnels.
2. Ops use the volume's own frame: x and z from the middle of the box, y up
   from its bottom. Everything else is world metres.
3. A doorway joins a room to another room or to "outside". To outside it needs
   at, a point on the outside face, and it stops at the first air it meets.
   Aim each doorway at a different wall: a second one on the same line is
   refused.
4. Make the content with the usual tools, then seat it with place: [{ id,
   room }]. Its bottom lands on that room's floor. Do not guess a height.
5. Read the reply. refused lists ops that were left out and why: fix and send
   only those. inside lists every node and camera in the volume with the room
   it reads and enclosure 0 to 1.

THE CHECK

Content meant for a room must read that room's name, and touch nothing else.
A camera meant to be inside must read enclosure 0.9 or more; under 0.6 it is
open to the sky. Call build_volume with only id to read inside again after
moving anything. The section rows are the same answer as a map.

LOOK

draw.shading hard shows facets (low-poly, chiseled, papercraft); soft rounds
them (clay, smooth). draw.cell 2 is rough and cheap, 1 the default, 0.5 fine.
A volume draws at most 300,000 triangles, so 0.5 is for boxes up to about
64 m a side; past that the call is refused and nothing changes. At 2 an
opening under 4 m wide pinches shut or folds: use 1 for anything with doors.
0.25 is only for a box 32 m a side or under whose painted landforms are all
10 m or under, tall and long as built (height; twice a radius or a cap's,
times its stretch or its cluster's count; an arch's span and legs; a cliff's
line): a small rock's thin beds
and cap stones show only there. On any other volume it is refused.
Stylization, edge, joints and rubble on the rock are not here yet: the
surface is plain rock at one cell size.`,ae=`Ground that has to HOLD something -- a castle on a hill, a house on a
slope, terraces, a river to the lake -- is shaped with stamp_terrain on the
terrain itself. Never lay a spheroid down as a hill or a box as a pad: the
terrain's own surface pokes through the one and floats under the other, and a
reroll moves the ground out from under both. A stamp is kept on the terrain
node, so a reroll, a param change and undo all keep it.

READ FIRST, THEN STAMP

- Every height is WORLD Y. probe_ground the spot before choosing one, and pick
  a level the ground is near: a pad 20 m above the slope is a cliff, not a pad.
- radius is the part held exactly; falloff is the blend back into the land
  around it. The reply gives the rebuilt ground under each new stamp, so place
  what stands on it from that number, not from the one you asked for.

WHICH STAMP

- A HILL WITH A FLAT TOP is ONE raise above the ground there: raise lifts
  everything inside its radius to its height, so a radius as wide as the keep
  plus a few metres is the platform, and a falloff of one to two radii is the
  slope up to it. Ground already higher stays; flatten instead to cut it level.
- A BUILDING PAD is a flatten at about the ground's own height there, radius
  half the building's longest side plus 2 m, falloff 3 to 6 m.
- A PLATEAU or a mesa is a flatten or raise with a SHORT falloff, which is
  what makes its edges read as cliffs.
- A CRATER or a pit is a lower; give it a raise around it first, a wider
  radius at a little above the ground, if it wants a rim.
- RICE TERRACES or stepped fields are a terrace on the slope: its height is the
  top step and steps is how many levels. It cuts the slope as it finds it, so
  centre it on the hillside, not on the summit, and leave it below the peak.
- A RIVER is a carve along the route from source to mouth: a point every 10 to
  30 m with the bends in it, width 4 to 12 m, depth 1 to 3 m, falloff about
  the width for banks. A carve sinks the ground it follows, so the bed falls
  where the land falls; end the path IN the lake or the sea it runs to.
- A ROAD or a path is a shallow carve, depth 0.3 to 0.6 m and width 3 to 6 m.
  A MOAT is a carve whose path closes on itself: repeat its first point last.

STYLE

style on the call, 0 (real) to 1 (cartoon), is how soft the stamps it adds
are; send the scene's terrain style, 0.25 when nothing says otherwise.
- It widens a falloff the stamp leaves out: 1.25 times at 0.25, 2.5 times at
  1. So leave falloff out for style to set it, and state it only where the
  edge matters: a cliff-edged mesa, a moat's wall.
- It eases a terrace's risers (rounding): 0.15 of each step at 0.25, 0.7 at 1,
  where the steps read as soft rolls. A stated rounding is kept.
- It never changes a number a stamp states, and never moves a radius, a
  height, a depth or a path: what stands on the pad still fits.
- Leave style off, or send 0, for a to-scale site, a surveyed-looking cut or a
  CAD-like ask: the stamps then land exactly as given.

Order matters: stamps apply in the order they were given, so a terrace after a
raise steps the new hill. To change one, read the list off get_scene and send
it back edited with replace: true.

Stamps stay put in metres when the island is resized (radiusBottom, height),
like its hills, so whatever stands on a pad stays level. After a resize, a
river that reached the old coast stops short of the new one: stamp it again to
reach. The user can also change any stamp by hand: its kind and sizes, or
delete it, in the terrain's Stamps section in Properties, and move, raise,
resize or turn it with the gizmo after clicking it in the viewport, where a
river's points can also be dragged, added and deleted. So read get_scene again
before a replace rather than sending back the list you wrote last.

WHICH TOOL

- stamp_terrain: anything the ground's HEIGHT can say at each spot -- a hill, a
  pad, a pit, steps, a channel.
- The terrain's own params and preset (update_node): the character of the
  whole island -- how tall, how wide, how eroded, rivers or none, a new seed.
- A cave, an arch, an overhang or a sea stack is ground over ground, which a
  height cannot hold: not a stamp, however it is carved.

A terrain the user is dragging right now is refused; leave it and come back.
A locked terrain is still stamped: every terrain is locked when it is made,
against a stray drag, and a stamp is a deliberate edit.

NOT FOR: a surveyed site's ground, which is measured and refused. See Terrain.`,oe=`A blob tree is a trunk under a few soft blobs: a SILHOUETTE, about 1 to 3
thousand triangles against 25 to 50 thousand for a detailed tree. It is still
the tree tool -- create_tree with a Blob preset -- never a cylinder and a blob
prim.

WHICH TREE WHERE -- blob trees are the DEFAULT; reach past them only for a reason:
- Most scenes: blob trees. Forests, woods, tree lines, groves, orchards,
  parkland, rows along a road and every tree in the background are always
  blob trees. For lots of foliage coverage (forest floor, hillsides, park
  fill, hedgerows), scatter blob trees and blob shrubs; spend detailed trees
  only near the region of interest.
- Ground cover, undergrowth, shrubbery, bushes, dense vegetation: Blob shrub,
  scattered.
- Every forest, wood or tree line is blob trees, even in a high-detail or
  photoreal scene: "high detail" means the buildings and props, not the
  forest's trees.
- In a photoreal or high-detail scene, detailed (branched) trees go only in
  the front row, at the edge of a clearing or by the subject, a dozen or two
  at most, as their own small scatter in front of the blob scatter. Outside a
  stylized scene, a hero or a close-up the camera studies may be a detailed
  tree, and a bare, dead or gnarled one is a detailed, branched tree. Every
  blob tree has leaves, so a bare or dead wood is a dozen or two of them in
  front and the wood behind left thin; tell the user a full bare wood waits on
  a leafless far tree.
- A stylized, low-poly or toy scene takes blob trees everywhere, the hero
  included: Blob oak forked or Blob maple with Bumps for a cauliflower
  broadleaf, Blob grove for tall stands, Blob cypress and Blob pine for the
  cones, Blob shrub mounds between them.
- A bare dead tree, or a photoreal bonsai or gnarled hero, is a detailed,
  branched preset (Huangshan pine, Asian pine, Hero oak): its branches are the
  subject. A stylized or low-poly bonsai, gnarled or twisted old tree is a
  blob tree with blobGnarl 0.8 to 1; a bonsai or a cloud-pruned pine is Blob
  bonsai, whose crown is flat pads.

A MIX, NEVER ONE TREE TOOL PER SCENE: read the reference region by region and
give each its own tree:
- Background and mid-distance: blob tree scatters.
- Foreground, at the region of interest, in a photoreal or high-detail scene:
  one or two detailed hero trees, or the front row of a dozen or two (above).
- Base dressing round each hero tree (below).
- Slope scatter where trees stand on a hillside: scree and grass between them.
- e.g. a hill town is blob trees mid-distance + one detailed hero tree by the
  square + slope scatter on the hillside; a stylized island is blob trees
  everywhere with a row of Blob palms; a photoreal beach puts one detailed
  Coconut palm in front of Blob palm scatters.
- No mix for a single request: "a tree", "an oak", "a lone pine on the hill"
  is ONE tree of the kind asked, with no scatter, no hero split and no base
  dressing unless the user asks for them.

BASE DRESSING -- a hero tree, or any tree the camera stands near, gets its foot
dressed as SEPARATE objects, never as geometry on the tree: two or three Blob
shrubs, a few rocks and a grass tuft, scattered round the trunk inside about
the crown's radius. Trigger: a hero or close-up tree, or a reference that shows
the ground at a tree's foot. Skip it for background scatters and for a lone
tree the user asked for on its own.

PLACING THEM:
- Scatter, never copy out: draw a closed curve round the ground, child ONE
  blob tree to it, and set repeat.path with circuit inside. A wood is hundreds,
  and blob trees are cheap enough for that: one scatter takes up to
  ${l} copies and the scene ${i} by default, ${r} at most.
- Massive counts are fine for blob trees: a scatter's far copies draw as one
  smooth shell and then as an ellipsoid on a stick, so a wood of thousands
  costs about what a few hundred near trees do. A detailed tree costs tens of
  thousands of triangles near the camera; keep its scatter to a dozen or two
  near the region of interest. Blob palms have no far levels (fronds have no
  shell): a few hundred at most.
- Vary them in the scatter, not by hand: scale bounds of about 0.7 to 1.3, and
  perAxis with a y span of its own for tall-and-thin against short-and-wide.
- Every copy in a scatter is the SAME tree, turned and scaled. A mixed wood is
  two or three scatters, each its own preset or seed; one reads as a
  plantation, which is right for one.
- A grove (Blob grove, or any stand of tall trees whose crowns touch) is a
  scatter with height variance: 6 to 9 copies close enough for crowns to
  overlap, perAxis y span about 0.85 to 1.2, so heights differ.

PRESETS:
- Broadleaf: Blob oak (broad, lumpy), Blob oak forked (two or three limbs, a
  big spreading crown), Blob maple (one big mass ringed by small lumps), Blob
  round (a ball, a street or park tree), Blob umbrella (a wide flat crown high
  on a long trunk, stone pine or acacia).
- Blob grove: a tall straight clear trunk (about 60% of the height) under a
  ragged stack of clumps, each pushed to its own side, with a few small clumps
  lower down. For tall-tree groves, pine or eucalyptus stands and woodland
  edges seen from the side.
- Conifers take the CONE, never round blobs: Blob pine (a cone; also spruce
  and fir, crown 2.5 to 4 times as tall as wide, a far one up to 5) and Blob
  cypress (a tall closed flame).
- Palms come as a wet/dry pair, so pick by climate: Blob palm (wet: beach,
  tropical, jungle, island; a curved bell trunk under 20 to 30 broad fronds
  arcing down) and Blob desert palm (dry: desert, oasis, arid; a straight
  column under a dense round ball of narrow pointed blades). Blob branching
  palm is a dragon tree or forked palm: a short trunk forking under a frond
  tuft on each arm. A photoreal close-up palm stays a detailed palm preset
  (Coconut palm, Date palm and the rest).
- Blob shrub: knee-high, for ground cover.
- Blob bonsai: a thick S-curve trunk under flat cloud pads leaning to one
  side, for a bonsai on a table, a temple garden pine or a niwaki; scale it
  with height down to 1 m, and scale the node for one smaller.

PARAMS (create_tree or update_tree params; canopy "Blob" turns any tree into one):
- height and radius size it, as on every tree. radius against the crown's
  height is its proportion: a crown never gets flatter than 0.6 times as tall
  as wide, so a wide radius on a short tree is cut back to fit; raise height
  for a broad crown.
- blobStyle "Stylized", "Mid" or "Natural" is the Stylization dial: one smooth blob
  on a coarse grid, through a lumpy many-blob crown on a fine one. It sets
  Lumpiness (leafNoise) and Blobs (foliageBlobCount) too; either can be stated
  after it. Pick it from the scene -- stylized or low-poly takes Stylized, a
  real one Natural -- and keep one level per scene.
- canopyTaper (Foliage taper), -1 to 1, shapes the canopy only: 0 is round,
  1 narrows it toward the top (a cone, a fir), -1 toward the bottom (a vase,
  an umbrella, a funnel). It shapes a single blob best, so a strongly
  tapered crown keeps foliageBlobCount 1. taper (Trunk taper), 0 to 1, shapes
  the trunk only: 1 thins it to its top, 0 keeps a column.
- bareFraction (Canopy base) is how much trunk shows below the crown.
- blobLimbs (Limbs) 1 to 3 forks the trunk, each limb under its own cluster;
  blobForkHeight (Limb fork height) is where, 0.3 to 0.6 of the bare trunk,
  and blobForkSpread (Limb spread) how far the limbs lean apart. Use 2 or 3
  for a big old oak or a park tree; 1 for a young or street tree.
  blobLimbVariation (Limb size variation), 0 to 1, 0 by default, sizes the
  limbs unevenly per seed: a heavy leader or two and thinner, shorter ones,
  each under a foliage mass to match, for an old or wind-shaped crown with
  uneven lobes; it also varies a bonsai's or a grove's clumps.
- blobClumpOffset (Clump offset) above 0 turns a one-limb crown into separate
  clumps stacked up the trunk on short stubs, each pushed to its own side;
  blobClumpFalloff (Clump falloff) shrinks them toward the top, and
  blobLowClumps (Low clumps, 0 to 3) adds small clumps down the clear trunk.
  The Blob grove look; bareFraction sets its clear trunk.
- blobBumps (Bumps) 0 to 1 covers the crown in small cauliflower lumps, the
  read of a stylized broadleaf up close; 0 for a far, smooth silhouette.
- blobVariation (Variation, default 0.5) is how far each seed moves the limbs,
  fork height, limb spread and trunk lean, so trees of one preset at other
  seeds never share a split. A scatter's copies share one seed, so a mixed
  wood is two or three scatters at different seeds. 0, with Bend, Twist and
  Wobble at 0, for a formal row.
- blobBend (Bend), blobTwist (Twist) and blobWobble (Wobble), each 0 to 1 and
  0.1 by default: Bend curves the whole tree over along its height (wind-swept
  coast, a ridge), Twist turns the clumps round the trunk toward the top, and
  Wobble waves the trunk and the crown's outline. Each seed takes its own
  direction, and Variation moves the amount per seed. 0 for a formal row.
  Bend is a share of the height (the top hangs up to 0.3 heights off the
  foot), so a 3 m and a 20 m tree bend alike. bendStart (Bend start), 0 to 0.9,
  is where up the tree the bend begins: 0 from the ground, 0.6 a straight
  trunk for its first 60% that curves over above.
- blobReach (Reach), 0 to 1, 0 by default: bends the tree over. At 1 the trunk
  climbs a third of the height, turns level and runs two crown diameters out,
  and its clumps fuse into one wide wedge of a canopy, tallest past the bend
  and stepping down to the tip, with a few lobes hanging under it and its
  limbs showing below; blobBumps scallops its top edge (more Bumps, more and
  smaller scallops). The trunk and limbs thicken and carry burls with Gnarl,
  and height stays the top. Any Reach between blends the crown part of the
  way. reachYaw (Reach direction), 0 to 360 degrees, turns the bend round
  from the seed's own side: aim it off the edge the tree stands on. reachDrop
  (Reach drop), 0 to 1, tips the run down so the crown hangs below the root off
  the edge. A tree leaning off a cliff, a ledge or a sea stack wants Reach
  0.6 to 1 with Gnarl high. Keep Reach at 0.7 or under on a Blob bonsai and
  0.5 or under on a Blob branching palm: past that their thick trunks turn
  tighter than they are wide and the bark creases at the bend.
- rootReach (Root reach), 0 to 1, 0 by default: four to seven thick exposed
  roots run out from the trunk along the tree's own ground and taper. The tree
  reads no surface, so they stay on its ground unless you say there is a
  ledge: rootLedge (Root ledge) is the height in metres of the edge the tree
  stands on, 0 by default; the roots on the side the tree reaches then trail
  down the ledge's face to uneven lengths. Stand the tree a trunk's width
  back from the edge, reaching off it.
- blobGnarl (Gnarl) 0 to 1, 0.3 by default, kinks the trunk at two to four
  sharp elbows (one or two on a forked trunk or a tree under about 2 m) and
  flares its foot into roots, so Bend, Twist and Wobble read on a trunk that
  turns: 0.8 to 1 for a bonsai, a gnarled or twisted old tree; 0 for a
  straight pine, a poplar or a formal row.
- blobPads (Cloud pads) 0 to 7, 0 by default, swaps the crown for flat cloud
  pads at several heights, wide and off to one side, each on a limb leaving
  the trunk at a bend; with Gnarl the trunk curves in an S and thickens. 4 to
  6 for a bonsai, a niwaki or a cloud-pruned pine; 0 for any other tree.
  With pads on, radius is the widest pad's half-width, so the crown reaches
  about twice radius on the side its pads swing to, and canopyTaper,
  foliageBlobCount, blobSizeMix, blobLimbs, blobForkHeight, blobForkSpread,
  blobClumpOffset and blobClumpFalloff do nothing.
- Palm params, read only on a blob palm (frondCount above 0 on a blob tree
  turns each crown blob into a tuft of fronds). A palm's crown is FRONDS ONLY,
  never a round blob: leafNoise, foliageBlobCount, blobSizeMix, blobBumps and
  the clump params move nothing on a palm, so leave them out. blobLimbs forks
  a palm into that many crowns.
  - frondCount (Palm fronds) per tuft, frondWidth (Frond width) 0 a narrow
    blade to 1 a fat paddle, blobFrondDroop (Frond droop) 0 a stiff spiky
    ball to 1 arcing well past level.
  - frondSection (Frond section) "Flat" (a thin blade, folded a little along
    its midrib), "Triangle" (ridge on top, flat underside, hard creases: the
    stylized and low-poly frond) or "Round" (a soft lobe). The three palm
    presets ship Triangle; set Flat for a real palm.
  - frondBulgeAt, frondBulge, frondTipTaper, frondBaseTaper (Frond bulge at,
    Frond bulge, Frond tip taper, Frond base taper) 0 to 1 shape each blade's
    outline: where it is widest, how much, how sharp the tip and how pinched
    the base.
  - canopyTaper (Foliage taper) 0 to 1 on a palm narrows the crown: every blade is
    widest nearer its base and thinner out to its tip, and the crown shaft
    pinches further.
  - Crown pieces, all 0 (off) unless the ask or the reference shows them:
    crownShaft (Crown shaft) 0 to 1, one smooth bulge where the fronds meet
    the trunk, for a royal, areca or bottle palm; crownShaftTaper "Down"
    (widest under the fronds, the default) or "Up". coconuts (Coconuts) 0 to
    12 with coconutSize, hung under the frond bases: a coconut palm, a beach,
    a tropical island; never on a date, fan or desert palm. deadSkirt (Dead
    skirt) 0 to 1 with deadSkirtLength (Skirt length), dry leaves thatched
    down the trunk under the crown: a fan palm, a Washingtonia, an unkempt
    date palm, a desert oasis; 0 for a groomed resort or street palm.
  - blobStyle on a palm trades count for size: "Stylized" draws fewer, wider
    fronds, a fatter shaft, fewer bigger coconuts and bold triangle skirt
    leaves; "Natural" more, thinner ones at real proportions.
  - rings with ringDepth above 0 cut leaf-scar bands round a palm's trunk
    (rings 20 to 40, ringDepth 0.05); both 0 on the presets.
  - trunkProfile (Bell trunk) 0 a plain taper, 1 a flared foot, a swell low
    on the trunk and a neck under the crown: 0.6 to 0.9 for a coconut or
    bottle palm, 0 to 0.3 for a desert column.
  - A windswept or leaning palm is blobBend 0.5 to 0.9; a cartoon palm is a
    short thick trunk, Triangle fronds and 7 to 9 of them.
- edge (Edge) "Round" smooth (the default), for smooth, clay, painterly or
  real asks; "Crisp" the same shape with every fold past 30 degrees sharp
  and the gentler ones smooth, for low-poly, faceted or papercraft asks and
  references with visible facets; "Chiseled" the crown clumps cut to a few
  big planes, sharp where they meet, for carved, hand-cut or hewn ones. Far
  copies keep the look. A palm has no clumps to cut, so Chiseled reads as
  Crisp; Triangle fronds keep hard creases always.
- blobSizeMix (Size mix) 0 is even blobs, a tidy topiary crown; 1 is one big
  mass with medium and small lumps round it, a natural maple or oak.
- seed names the individual.

There is no colour on a tree: Atlas paints it from the prompt.`,se=`Every Chisel scene is a session on the user's account, the way every other
World Labs app keeps its work. A new scene gets its own session and its own
address in the browser, and it saves to the account by itself: edits are
written a moment after they stop, with no button to press. It starts as
"${c[`chrome.session.untitled`]}"; it can be renamed from ${c[`panels.dialog.library.title`]}.

Where scenes live:
- On the account: every scene made in Chisel. Listed in ${c[`panels.dialog.library.title`]} with a
  cloud icon, from any browser the user signs in on.
- In a folder on this computer: a .chisel file the user opened and chose to
  keep off the account. Listed in ${c[`panels.dialog.library.title`]} with a folder icon. The folder is
  set in ${c[`chrome.panel.settings`]}, under ${c[`settings.section.files`]}, and starts in Downloads. Chrome asks to allow
  the folder once per visit unless they chose to allow it on every visit. Other
  browsers have no folder access, so there a scene stays on the account or is
  downloaded.
- In this browser: a working copy of the open scene, for edits not yet written
  and for coming back after a reload. It is not a place to keep scenes.

Moving scenes:
- ${c[`common.download`]}, in a scene's menu in ${c[`panels.dialog.library.title`]}, gives a .chisel file that
  carries the scene's outputs -- renders, flythroughs, depth, splats and
  reference images -- so they show wherever the file is opened, in another
  account or on another server. ${c[`common.download`]} always opens an "${c[`panels.dialog.download.title`]}"
  dialog first: the file name, checkboxes for "${c[`panels.dialog.download.renders`]}" (with their depth
  and upscales), "${c[`panels.dialog.download.flythroughs`]}" and "${c[`panels.dialog.download.history`]}". When
  there are iterations, a "${c[`panels.dialog.download.which`]}" picker chooses which rows go.
  ${c[`panels.dialog.download.renders`]} and
  ${c[`panels.dialog.download.flythroughs`]} start on, version history starts off, and every iteration
  starts picked. The dialog shows the estimated file size.
- "${c[`chrome.sceneMenu.importScene`]}" asks whether to save the scene to the account or keep it in the
  folder. Either way it opens as a new scene of its own; nothing on stage is
  replaced. Outputs the file carries that this account cannot read are
  uploaded into the project on open.
- Deleting a scene from the account puts it in the "${c[`panels.shelf.bin`]}" for 30 days,
  where it can be restored, and then it is gone. A folder scene is a file:
  deleting it deletes the file.

A scene's outputs are always kept in the project on the account, wherever
the scene itself is kept: only the scene document lives in a folder.

If a save fails, the edits stay in this browser's copy and Chisel tries again;
the account still has the last copy that saved.

You cannot save, open, download or delete scenes. Point the user to ${c[`panels.dialog.library.title`]}
or ${c[`chrome.panel.settings`]}. Do not guess at storage limits or retention beyond this note.`,Z=new Map([[`arch heads`,re],[`atlas`,C],[`blob trees`,oe],[`battlements`,J],[`cameras`,D],[`caves and arches`,`CAVES AND ARCHES

You called shape_terrain_3d for a cave, a natural arch, an overhang, a sea
stack or a hoodoo: ground with a hole in it or a column standing out of it, a
shape a height map cannot hold, carved into the terrain node and meshed as one
solid with the ground. Never build one from primitives: a box cut leaves a
square hole, a torus arch floats off the slope, and a cylinder stack stands in
the ground rather than growing out of it.
Each call states the whole list, at most 8: pass the old features (get_scene's
\`features\`, or the last reply's) with the new ones, or the old ones go.
Read probe_ground first and put each \`at\` on ground that suits it: a cave or
an overhang at the foot of a wall or a slope, an arch or a stack on the coast
or a ridge.
A cave is cut into rock that is already there, so build the mesa or cliff
first, in the same call and listed before it, and aim the cave at its wall.
Pass \`cliff\` (metres) only on soft ground with no wall to cut, never for a
cave in a mesa or cliff that exists.
An arch wants thickness under half its height, or nothing is open.
Use detail "draft" for the background and mid-distance, and "final" only for
one close hero feature in the last render.
Check the reply: pieces is 1 unless a stack stands in open water, and each
feature's box says where it landed. A refusal names the feature by its place
in the list and changes nothing.

Which feature:
- cave: a hollow cut into rock that is already there. This cut is the
  default for a cave, alcove or rock shelter on rocky ground: a mesa, butte,
  cliff or rock wall, so build the rock first and aim the cave at it. Put
  \`at\` at the foot of the wall; with no yaw it runs straight uphill, INTO
  it, and a mouth on the scree below walks in to the wall. length is how deep,
  wander bends it, drop sinks the far end. A shallow alcove is length about
  radius.
  \`cliff\` (metres) is the other mode: the cave brings its own sandstone
  cliff, mouth on its scree, for soft or earthy ground with no wall to cut,
  or when the user asks for one freestanding cliff with a cave. Leave radius
  out with a cliff and the opening is a quarter of the cliff tall: wide and
  low, the Mesa Verde alcove. Never pass \`cliff\` for a cave in a mesa or
  cliff that is already there: it stands a second cliff in front of it.
  dripstone (0 to 1, off unless stated) hangs stalactites from the roof and
  stands a stalagmite under each, any pair that meets joining
  as a column: use it for a limestone cave, a cavern or a show cave, about
  0.5, and leave it
  out of a sandstone alcove, a sea cave or a mine. dripMin and dripMax are
  their lengths in metres (absent: up to 0.6 of the radius); seed lays them
  out. They keep off the mouth and a walking strip down the middle, so a
  cave under about 1.8 m in radius has no room for any, and detail "draft"
  keeps only the longest (800 triangles of them, 4,000 at "final"). Never
  build them from cones.
- arch: a natural bridge or sea arch. \`at\` is the middle of the opening at
  the ground; span and height size the hole, thickness the rock round it, and
  yaw turns the span. Thickness under half the height, or nothing is open.
  With \`cut\` true it is a hole through a cliff or mesa wall already there
  instead of a fin of its own (the Cliffs and canyons note).
- overhang: a notch under a cliff edge. \`at\` is on the face, depth how far
  back under the rock it reaches.
- stack: a sea stack / cliff outcrop, a jointed pillar at sea or inland. On
  land it grows out of the ground; in open water it is a piece of its own,
  which is right for a stack. Its dials are in the Sea stacks and outcrops
  note.
- hoodoo: a rock column under a cap, one or a cluster, carved from the same
  jointed, bedded rock as a mesa and a cliff. Plain, it is a badlands spire
  with a lopsided cap stone; bands is the soft beds eaten into it, 0 none.
  A mushroom rock, table rock, pedestal or balanced rock, fairy chimney or
  caprock pillar is a hoodoo with a flat caprock. capThickness (metres) makes
  the cap a level slab; capRadius 1.6 to 2.4 times radius is how far it
  overhangs; capLedges 2 or 3 steps its underside in to the neck; neck 0.2 to
  0.4 narrows the column under it; taper 0.2 to 0.4 widens the foot; capStones
  2 or 3 stacks boulders on top (absent 2 on a slab); talus 0.2 to 0.4 piles boulders against one
  side of the foot (rubble overrides their amount and sizes, as in the
  Landform rubble and layers note); relief 1 (absent) cuts joints, chimneys
  and beds, 0 leaves a clean column. A thin spire with a small cap is
  capRadius about 1.2 times radius and no ledges.
  style 0 to 1 (absent 0.25) is its stylization, as a cliff's: 0 to 0.25 real
  layered rock with thin strata, 1 a few big chunky blocks. edge soft,
  chiseled or crisp cuts its faces and shading hard or soft draws them, as a
  mesa's; a new hoodoo is chiseled.
  wobble 0 to 1 (absent 0.3) is how far it is from lathe-turned: the column
  wanders as it rises and the cap sits off-centre and tilted, each hoodoo of
  a cluster its own way by seed. Raise it for a weathered look; 0 only for a
  plumb column.
  count 2 to 7 stands a cluster in ONE feature on a low mound: the stated
  hoodoo is the biggest, the next two or three a middle group whose caps run
  into one, the rest thin spires, all smaller by spread (0 alike, 1 very
  mixed), laid out by seed.
  Use count, not several hoodoo features side by side: their boxes may not
  share ground. The slab's top is flat, at the ground at \`at\` plus height
  plus capThickness (the reply's box runs a few metres higher), and tilts with
  wobble (level at 0), so trees and shrubs can stand on it.
  Not a hoodoo: one loose boulder (a rock), a table wider than it is tall (a
  mesa), a mushroom that is a plant, a building's column.

Working with them:
- Read probe_ground first and put each \`at\` on ground that suits it: a cave
  and an overhang want a wall or a slope, an arch and a stack want the coast
  or a ridge. A mesa and a cave cut into it go in one call, mesa first.
- Each call states the whole list: pass the old features (get_scene's
  \`features\`, or the last reply's) with the new ones, or the old ones go.
  At most 8 on one terrain.
- Build with detail "draft" (about 3,000 triangles and well under a second
  each) for anything in the background or mid-distance; use "final" only for
  one close hero feature in the last render. The reply gives each feature's
  box, triangles and ms.
- Distance detail is automatic and has no setting: the viewport draws a far
  landform from coarser meshes (1, 2 and 4 m cells) and a near one in full,
  so landforms in the background are cheap. Captures, exports and splats
  always use the full mesh.
- A feature is part of a mix, chosen per region from the reference read: a
  coast is cliffs plus one stack or sea arch, with surf and scree by slope
  scatter; badlands are a cluster of hoodoos at draft with one final hoodoo
  up close. A single cave mouth or arch asked for alone needs no mix.
- The ground probes read the TOP of an arch or a cave roof as the ground, so
  stand people, trees and buildings beside a feature, not under it.`],[`mesas and buttes`,`MESAS AND BUTTES

A mesa or butte is a flat-topped table of rock with sheer walls standing on a
skirt of fallen scree: Monument Valley, the Colorado Plateau. Build it with
shape_terrain_3d kind "mesa", never as a terrain height or a box: a height map
cannot hold a sheer wall, and a box has no joints, no lean and no scree.
Each call states the terrain's WHOLE feature list: pass back every feature
get_scene shows that should stay, or it is cleared. State \`at\` in world
[x, z], radius and height: a mesa is wider than it is tall (radius at least the
height), a butte narrow (radius under half the height). Leave the other dials
out unless the ask or the reference shows them; each absent one builds the
default. Give a group varied radius, height, seed and yaw, never copies of one.
Build at draft; detail "final" is for one close hero mesa and costs three times
the triangles. Read the reply before going on: pieces should be 1, and each
report gives a feature's box and triangles. A refusal says what to change and
leaves the terrain as it was. Scree at the foot is the
mesa's own talus dial, not boxes or blobs. Place things beside a mesa or on its
top: ground probes read the highest rock.

Mesa, butte or cliff:
- mesa: broad, wider than it is tall (radius at least the height).
- butte: narrow, radius under half the height. The same kind; a small radius
  makes it lean back more and stand on a taller skirt.
- cliff: a long wall at the edge of high ground is kind "cliff" on a line,
  not a mesa (the Cliffs and canyons note). A mesa stands free with ground all
  round it.
- spire: thinner than a butte (radius under a fifth of the height) is a hoodoo
  or a stack, and so is a mushroom or table rock on a stem (a hoodoo with
  capThickness).

The dials:
- taper 0 to 1: how far the walls lean back as they rise. 0 is sheer, 0.5 the
  usual desert table, 1 a battered, stepped wall. Each joint block leans on
  its own and thin pieces taper more, so a butte at 0.5 already leans further
  than a broad mesa does.
- relief 0 to 1, the detail dial. 0 is a plain polygon block with an even
  lean and a smooth skirt. 0.5 adds the main joints and one lean per block.
  1 adds chimneys that stop part way down, flaking slabs, rills and fallen
  blocks on the skirt. Every level is simplified to the same triangle
  budget, so relief changes the look far more than the cost.
- talus 0 to 0.6, default 0.4: the scree skirt's height as a share of the
  mesa's. 0 stands the wall straight on the ground.
- sides 5 to 12, default 8, and stretch 1 to 2.5, default 1.3, long along yaw:
  the plan. A long, narrow plan reads as a fin of tableland.
- The caprock rim and the soft bands across the wall come with every mesa; no
  dial is needed for them.
- edge (chiseled, crisp or soft) and shading (hard or soft) are how its faces
  meet and shade, as on a cliff: a new mesa is chiseled and hard.
- stylization (style, 0 to 1) is the cliff's scale on a mesa: 0 and 0.25 real
  layered stone (thin strata, wandering joints), 0.7 chunky, 1 cartoon (a few
  big blocks, deep beds, a lip at the rim, and past 0.25 a table lower and a
  little wider than radius and height say; an arch or cave cut into it lowers
  with it). taper stays as stated. Give a mesa and the cliffs and hoodoos
  beside it one value; a new mesa with none stated is stored at 0.25.

Working with it:
- \`at\` is the middle of the plan on the ground; height is from there to the
  flat top.
- Two mesas, or a mesa and a cliff, that stand close enough to meet melt
  into one rock rather than one slicing the other.
- A building on a big headland or table, its face close in the shot: build
  that terrain at detail final (one value for the whole call, so every
  landform on it goes final), about 0.6 m cells against draft's 1.06 m on a
  100 m mesa. A cliff line in front of it at draft is no finer (about 1.4 m
  at 40 m tall), and a mesa a cliff runs into meshes at the coarser of the two.

Cost (the tool answer reports triangles and ms for each piece):
- draft: about 5,000 triangles per 60 m of rim, at least 5,000 and at most
  40,000; about a second for a small mesa, 4 to 5 seconds for a 100 m one.
  Use it for every mesa in the background and mid-distance.
- final: up to three times draft's triangles, 2 to 4 seconds a small mesa
  and about 30 seconds a 100 m one. Use it only for one close hero mesa that
  fills the shot. Detail is one value for the whole terrain, so stand that
  mesa on a terrain of its own and keep the other tables on one at draft.
- For a range of tables, reuse one mesa with a new seed, yaw, radius and
  stretch rather than many finals.

A mesa is part of a mix, chosen per region from the reference read:
- desert or canyon land: mesas at draft as the backdrop, one close butte at
  final, scree by slope scatter, sparse shrubs.
- hill town or valley: one mesa at draft on the skyline behind the built part.
- Not for a single rock prop or a lone boulder; build that alone.`],[`cliffs and canyons`,`CLIFFS AND CANYONS

A cliff is a long rock wall: a scarp at the edge of high ground, a sea cliff,
one side of a canyon. Build it with shape_terrain_3d kind "cliff", never as a
terrain height or a row of boxes: a height map cannot hold a sheer wall, and
boxes have no joints, no lean and no scree.
Each call states the terrain's WHOLE feature list: pass back every feature to
keep, with the id the last reply or get_scene gave it, and new ones without an
id. \`at\` and \`to\` are the line along the wall's top in world [x, z] (1 to 15
\`to\` points, at most 400 m in all); height is from the highest ground on the
line to the flat top; leave width out unless the wall must be thin (never under
a fifth of the height). A canyon is two cliffs facing each other with the floor
between them left as the ground. An arch through a wall is kind "arch" with
\`cut\` true, \`at\` on the cliff's line and \`yaw\` along it, in the same call and
after the cliff. Landforms that meet melt into one rock, so nothing has to be
kept apart. Build at draft; detail "final" is for one close hero wall. Read the
reply before going on: each report gives a feature's id, box and triangles, and
pieces over 1 means rock standing apart from the island, which is right only
for a stack out at sea. A refusal says what to change and leaves the terrain
as it was. Place things beside a wall or on its top,
not under an arch: ground probes read the highest rock.

The cliff:
- \`at\` and \`to\` are the line along the wall's top, in world [x, z]: \`at\`
  where it starts, \`to\` 1 to 15 points it runs on through, at most 400 m in
  all. Bend it with more points; it never closes into a ring (that is a mesa).
- height is from the highest ground on the line to the flat top; width the
  top's breadth across the line (absent 0.4 of the height, at least 4 m).
- taper, relief and talus are a mesa's dials: wall lean, detail (0 a plain
  wall, 1 joints, chimneys and fallen blocks) and the scree apron as a share of
  the height. Absent: taper 0.3, relief 1, talus 0.3.
- stylization (style, 0 to 1) dresses the rock: 0 and 0.25 read as real layered stone (thin
  strata, wandering joints, shallow beds), 0.7 chunky, 1 cartoon (big blocks on
  straight joints, deep beds, a leaning wall, a lip at the rim, and a wall
  squatter than its height says; an arch or cave cut into it lowers with it).
  Match the scene's look; a new cliff with none stated is stored at 0.25. blockSize, jointWarp,
  beds, jointDepth, strata, lip and squash set one of those by hand and stay
  as stated at any stylization. A mesa takes style on the same scale: give a
  mesa and the cliffs beside it one value so they read as one rock.
- edge is how a cliff's or a mesa's faces meet: chiseled (big flat facets and
  sharp creases, what a new one gets), crisp (fine facets that keep every
  ledge) or soft (rounded over). shading is hard (each face flat) or soft
  (smooth) and never moves the shape; it is hard on a chiseled or crisp edge
  unless the call says soft. An edged wall's triangles follow its facets, not
  the budget below: fewer when chiseled, more when crisp or soft. Landforms
  that meet share one edge. One already standing keeps its edge when the call
  leaves it out. Pick both as the Style direction note says, from the ask and any
  reference picture.
- Cost: about 5,000 triangles at draft per 60 m of line, three times that at
  final. Draft for every wall but one close hero face.

A wall of big jointed blocks is kind "blockcliff" instead: basalt columns, a
voxel or blocky look, any wall whose blocks are the subject. It is straight:
\`at\` the middle of its foot, length along yaw, depth through it, height from
the ground at \`at\`. opening cuts an arch through its middle under stacked
slabs. It takes none of a cliff's dials. Set its blocks from the reference:
- tall thin columns (basalt, organ pipes): aspect 0.9 to 1, scale 4 to 6.
- wide flat slabs in beds: aspect 0.1 to 0.3, heightVariance 0.6, scale 8 to 14.
- big rounded blocks (granite): rounding 0.8 to 1, variance 0.8, joint 0.6.
- massive walls with few joints: scale 14 to 20, variance 0.9.
style (0 real to 1 cartoon, 0.25 absent) is the scene's terrain style, set
from the reference's look: it rounds edges, widens joints, spreads block sizes
and pushes the lip out, never a field you state, and leaves scale alone.
With no reference leave them out (10 m blocks, variance 0.6, aspect 0.7). Rock
thinner than half a block vanishes, so a thin fin needs a smaller scale. Draft
fits about 5,000 triangles a wall; the reply's scale is coarser than asked
when it was over.

A canyon is two cliffs facing each other, their lines a few tens of metres
apart with the floor between them left as the ground. A slot canyon is two
tall cliffs whose faces stand under 10 m apart: the gap is the lines'
spacing less one width, so give each the narrowest width, a fifth of its
height, and space the lines that plus the gap.

Cliffs, mesas and stacks that meet melt into one rock: a cliff run into a mesa
fillets into its wall, and a cliff band of several short cliffs reads as one
broken scarp. Nothing has to be kept apart.

An arch through a wall: kind "arch" with \`cut\` true, \`at\` on the
cliff's line and \`yaw\` along that line (the hole runs across the yaw; with
none it runs along z, through a wall that runs along x). span and height size
the opening itself (no thickness: the wall is the rock round it); the floor is
the higher of the wall's two feet, where each face meets its apron, so it never
trenches the scree, and the hole runs out through both faces. Put it in the same call as the cliff, after it. A cave aimed at the
cliff's foot is cut into it the same way.

A canyon is a mix, chosen per region from the reference read:
- cliff walls along both sides, relief 1 on the near one;
- talus scatter at their feet by slope scatter (scree and boulders where the
  ground is steep);
- mesas at draft as the backdrop beyond the rim;
- shrubs on the ledges and the floor, sparse.

Not this note: a single boulder (a rock prop), a gentle hill (the terrain's own
height), a cliff-side restaurant or house (the building is the subject; the
ground under it is the Terrain note), or a cliffhanger.`],[`sea stacks and outcrops`,`SEA STACKS AND OUTCROPS

A sea stack / cliff outcrop is a jointed pillar or slab of rock standing on its
own: a sea stack off a coast, an outcrop or crag inland, a tor on a moor, a
pinnacle forest, an alien spire. Build it with shape_terrain_3d kind "stack",
never from boxes or cylinders: those have no joints, no beds and no foot.
Each call states the terrain's WHOLE feature list: pass back every feature to
keep, with the id the last reply or get_scene gave it, and new ones without an
id. State radius (half the base's width) and height (top over the ground): a
slab is about 2:1 tall to wide, a pinnacle 4 to 6:1. Leave the other dials out
unless the ask or the reference shows them; each absent one builds the default.
A stack out at sea is a piece of its own, so pieces over 1 in the reply is
right for it and wrong for anything else. Stacks, cliffs and mesas that meet
melt into one rock. Give a group varied height, radius and seed, never copies
of one. An arch through a stack's base is kind "arch" with cut true and \`at\`
at the stack's own centre, in the same call. Fallen rock at the foot is the
stack's own rubble dial, not boxes. detail is one value for the whole call
and stays on the terrain: draft, unless one close hero shot needs final. Each
report gives a feature's id, box and triangles; one melted into an earlier
feature reports 0 triangles and \`joined\`. A refusal says what to change and
leaves the terrain as it was. Place things beside a stack or on its top:
ground probes read the highest rock.

Where it fits:
- Coasts: sea stacks, rocky shores, tidal flats, headlands. Water is optional;
  leave it out when no sea is near.
- Inland: desert and mountain outcrops, crags, tors, butte spires.
- Alien, exotic and fantasy ground: pinnacle forests, otherworldly spires,
  top-heavy rocks that look as if they float, karst towers like Zhangjiajie.

The dials (absent is the default in brackets):
- radius and height: half the base's width and the top over the ground. A
  slab is about 2:1 tall to wide; a pinnacle 4 to 6:1.
- stretch 1 to 3 [1.2] long along yaw; 1.5 or more is a slab.
- sides 4 to 12 [6] joint faces round the plan; joints 0 broad columns to 1
  narrow ones [0.7]; beds 0 to 4 [2] horizontal bedding breaks.
- tilt -30 to 30 [0] degrees the top falls toward +yaw; lean -10 to 10 [0].
- neck 0 to 0.7 [0]: an undercut a third up, the block above it top-heavy.
- notch 0 to 0.8: eaten in at the shoreline.
- taper 0 to 1 [0.15]: the walls' lean back.
- edge soft, chiseled [default] or crisp; shading hard [default unless the
  edge is soft] draws flat facets, soft rounds the light.
- rubble, layerTaper and blockTaper: the Landform rubble and layers note.

Mixes (from the reference read):
- sea stack: one stack with notch, a cut arch through its base (kind "arch",
  cut true), rubble at the foot, and blob rocks scattered on the platform.
- stack group: three or four stacks of varied height and seed, one with a
  neck, rubble round each foot, small trees on ledges and tops, water.
- alien spires: many thin stacks (radius under a fifth of the height) with
  tilt and lean varied, few beds.

Not this note: a single boulder or standing stone (a rock prop), a gentle
hill (the terrain's own height), a mesa (wider than tall, Mesas and buttes),
or a city skyline's spires (buildings).`],[`landform rubble and layers`,`LANDFORM RUBBLE AND LAYERS

Stacks, mesas and cliffs share three dials in shape_terrain_3d, and with a
standing arch a fourth, erosion. Every one left
out, or at 0, builds the plain form, so add them only where the ask or the
reference shows them.
They go ON the feature, in the same shape_terrain_3d call that states the
whole list (keep each kept feature's id): rubble { amount 0 to 1 } is fallen
rock round the foot (on ledges too with slopes), drawn as instances so it is
cheap, and 0.4
to 0.7 reads as a rocky base; layerTaper { amount, pattern } slopes each bed
(stepped for terraces, undercut for overhanging layers); blockTaper { amount }
makes each block of a stack taper and lean on its own. Never build a
landform's rubble from boxes, and never add rubble to a clean mesa, a plinth
or an indoor wall. Sizes are metres in the world; a refusal says what to
change and leaves the terrain as it was.

rubble: fallen rock round the foot and on ledges, drawn as instances of one
large and one small boulder shared by the whole scene, so it is cheap.
- amount 0 to 1: 0 none, 1 a full apron.
- size [min, max] metres across [scree up to a tenth of the height].
- spread 0 to 1 [0.25]: how far the apron runs, as a share of the base width.
- slopes 0 to 1 [0]: share that lands on ledges and gentle slopes up the rock.
- mix 0 scree to 1 boulders [0.5]; slab 0 chunky to 1 flat slabs [0].
- shading hard or soft [the landform's]; seed.

layerTaper: each bed's sides sloped, in a pattern up the wall, for walls that
look less boxy.
- amount 0 to 1; variation 0 to 1 [0.3]; seed.
- pattern stepped [default] (a ledge at every seam, terraced), undercut (each
  bed overhangs the one below), alternating (hard beds proud, soft recessed),
  random.

blockTaper: each block of a stack tapers and leans on its own; amount 0 to 1,
variation 0 to 1 [0.5].

bedHeight and bedWobble (stack, mesa, cliff, hoodoo): how the beds are laid,
for layers that are not evenly spaced or dead level. Left out, the beds stay
even as before.
- bedHeight [least, most] metres: each bed picks its own thickness in the
  range (no thinner than the mesh holds; the top bed takes what is left), and
  the strata and the tapers both work in those beds, so it shows only on a
  wall with strata or a taper. Stated alone the beds are level. Scale it to
  the rock: an even bed is a twelfth of the height, so on a 36 m mesa [2, 4]
  is a little uneven and [1, 7] thin and thick beds mixed. On a stack with
  beds 0 the upper half stays unbroken.
- bedWobble 0 to 1: 0 flat and level, 0.3 gently wavy, 1 strongly wavy. Each
  bed rides its own wave, sized by its thickness; beds never cross.
- On a hoodoo both move its thin strata; its soft-bed pinches (bands) stay.
- A style moves stated ones: toward 0 a wider range and more wobble, as
  stated at 0.25, and at 1 even, level beds.

Both tapers take taperProfile linear [default], bulge (pillowy, rounded
blocks), hollow (eroded in) or s-curve, with profileAmount 0 to 1 [0.5].
taperSubdiv auto [default] adds rings to a curved side only where the meshing
cell can show them; leave it on auto.

erosion: weathers the rock of a standing arch (not a cut one), a stack, a mesa
or a cliff. Soft beds are eaten back, the opening or wall goes ragged, and
the fallen rock lies at the foot as rubble by itself; it never falls down.
- amount 0 to 1: 0.3 worn, 0.6 clearly eroded, 1 as far as it still stands.
- hardness 0 even rock to 1 hard and soft beds far apart [0.6]: ledges and
  hollows.
- wind degrees it blows toward, windStrength 0 to 1 [0]: eats the windward
  faces, for wind-carved rock.
- seed [the landform's]; style 0 to 1 [the landform's style, or 0 on an arch]
  makes it simpler: near 1 the bites merge into one clean opening. It goes
  inside erosion; an arch takes no style of its own.

Picks:
- an eroded, weathered or hoodoo-like arch: kind arch with erosion amount
  0.6 to 0.8, hardness 0.8; thickness at least a third of the height so the
  legs have rock to lose.
- wind-carved rock: erosion amount 0.6, windStrength 0.7 to 1, wind set.
- a rocky base, scree, fallen boulders: rubble amount 0.4 to 0.7.
- a shore of flat slabs: rubble slab 0.6 to 1, mix 0.7.
- stepped, terraced or ledged strata: layerTaper stepped, amount 0.5.
- uneven, irregular or wavy layers, strata that look too regular: bedHeight
  with a wide range and bedWobble 0.5.
- overhanging, undercut layers: layerTaper undercut.
- bulging, pillowy blocks (a stylized stack): blockTaper with taperProfile
  bulge, profileAmount 0.6 to 1.

Not this note: a clean mesa, a sculpted plinth, an indoor rock wall, a smooth
dome or a single boulder.`],[`chisel`,S],[`cloth`,U],[`connecting an agent`,`Chisel can be built by an agent that runs OUTSIDE it: Claude, Codex, Cursor,
VS Code's agent, OpenCode, Gemini CLI, Antigravity, or any app that runs MCP
servers. MCP (Model Context Protocol) is the open standard those apps use to
reach tools. A small bridge program runs on the user's computer, and the
agent drives the open Chisel tab through it with the same scene tools
Chisel's own agent has.

Why it helps:
- Credits. Chisel's built-in agent charges the user's Atlas credit balance for
  every model turn. An outside agent's thinking runs on that app's own plan
  (their Claude, ChatGPT, Cursor or Gemini subscription), so building,
  editing and reading the scene from it spends no Atlas credits.
- Renders, fly-throughs, splats and reference pictures still cost Atlas
  credits at the usual rates; the user presses those in the tab.
- They can keep using the agent they already work in, with its own history.

How to connect: the Agent panel's model picker, under Connect an agent. Pick
the company, then the app. Claude has one option, the Claude app:
- The Claude app: download the .mcpb and open it in the app. Its Code tab
  (Claude Code, also the claude CLI) uses the copy command on the same card
  instead; a Claude Code chat that connects is shown as the Claude app.
- Codex, OpenCode, Gemini CLI: Copy command, run it once in a terminal, then
  start the agent. Codex starts the bridge when it opens a session.
- Cursor and VS Code: one click (Add to Cursor, Add to VS Code).
- Antigravity, or any other MCP app: copy the config into its MCP settings.
- Every app runs the bridge with npx, which needs Node.js 22 or newer.
- Then start the agent and click Allow on the card in the Chisel tab. Allow is
  what lets it touch the scene; until then it can do nothing.

Using it:
- The user talks to the agent in its own app. Turning on chat mirroring shows
  that chat in the Agent panel, and the user can type to the agent there too.
- Several agents can be connected at once; each builds in the tab where it
  was allowed. Use this tab moves an agent to the tab being looked at.
- Disconnect ends the link. The scene is saved either way.

When it does not connect:
- No Allow card: the agent is not running, or was added before the latest
  setup. Start it again; if a card says the bridge is too old, add it again
  from Connect an agent and restart it.
- "Old connection key" or "another connection key": every agent carries this
  browser's key, so a key reset, or an agent added from another Chisel site,
  stops it. Reinstall it from Connect an agent.
- "Port 41414 is busy": another program holds the bridge's port. Quit it, or
  restart the agent.
- The browser asks about local network access: allow it. Safari blocks the
  bridge on deployed sites; use Chrome.
- "You turned it away": Deny was clicked. Restart the agent, or Connect again.

You cannot install, connect or allow an agent for the user. Walk them through
these steps, in this order, and name the button they are looking for.`],[`junctions`,q],[`design variants`,O],[`explaining a system`,k],[`path structures`,I],[`floorplans`,b],[`imports`,w],[`kitbash`,T],[`interiors`,W],[`slope rules`,G],[`look`,E],[`lattices`,F],[`lettering`,`Words are ONE CALL: create_text raises a whole sign, plaque or
inscription as a single closed solid, with the holes in O, A and B left open.
Never spell letters out of boxes and cylinders; nobody reads them, and they
cost dozens of nodes.

- SIZE is the height of a capital letter. Read from the distance the shot
  stands at: a door number or plaque 0.08 to 0.15 m, a shop sign 0.3 to 0.6 m,
  a name across a facade or a gate 0.6 to 1.5 m.
- DEPTH defaults to a fifth of size. Raised letters on a board 0.02 to 0.05 m;
  free-standing letters (a park name on the ground) 0.15 to 0.3 m.
- The answer gives the measured [width, height, depth]. Size the board, the
  lintel or the wall to that width plus a margin, rather than guessing.
- The text stands upright, read from +Z, bottom middle on position. Turn it
  with update_node to face the way the wall faces, and set it flush with the
  face it is on, half its depth out.
- CARVED words cannot be cut in: the lettering is a mesh and takes no csg
  role. Set depth 0.01 to 0.02 m almost flush, and tell the user it stands proud.
- Two lines are one call with a line break; align sets left, center or right.
- One font today, a display serif. Latin letters, digits and punctuation only:
  a word in another script is refused, so say so to the user rather than
  faking it in shapes.`],[`real places`,g],[`roofs`,X],[`standing on a real building`,L],[`tiled layouts`,K],[`struts and spirals`,`create_form makes one closed mesh per call and answers { id, size, triangles }:
size is its [x, y, z] in meters, so the next call can stand something on it or
beside it without a look. kind "geodesic" and kind "helix" need position (a dome's
base center on the ground; a helix's axis, level with where its tube starts,
so lift it by the tube radius to rest on the ground); kind "struts" takes none and lands over its source
at the world root. geodesic: radius, frequency 1 to 10 (3 is the classic dome)
and cut for a dome (0 a hemisphere, 0.3 a shallow cap, -0.2 five-eighths; left
out it is a ball); add strut, the bar radius, for a frame, where a whole ball
tops out at frequency 5. struts: of (a node id drawing under 20,000 triangles)
and strut; crease 20 keeps a box's 12 edges; hide the source after. When the
answer carries pieces, the bars do not all meet: lower crease and call again. helix:
radius, pitch per turn (more than the section's height), turns up to 50,
section as a tube radius or [width, height]. cage bends any of them; a move
that carries a cage point past its neighbour is refused. The
result is a fixed mesh: to change frequency, turns or edges, delete it and
call again; update_node still moves, turns and scales it. A refusal names the
param to change and adds nothing. Stylization does not reach it yet.

create_form builds three things in one call that are slow and wrong when
stacked from primitives.

A GEODESIC DOME is kind "geodesic". frequency splits each icosahedron edge:
1 is the bare icosahedron, 2 reads faceted, 3 is the classic dome, 4 to 6 reads
nearly round. cut sets the base: 0 a hemisphere, -0.2 the 3v five-eighths dome
of a greenhouse or a playground, 0.3 a shallow cap over a planetarium or a
pavilion. Leave cut out for a ball (an Epcot sphere, a sculpture). Faceted
panels by default; add strut to get the frame instead: 0.02 to 0.04 m for a
greenhouse of 3 to 6 m radius, 0.05 to 0.08 m for a climbing dome. Glass is a
second, panelled dome of the same radius and frequency inside the frame.

A FRAME OF ANY SHAPE is kind "struts" with of: the node's sharp edges become
bars with balls at the joints, staged at the world root right over it. Build
the shape first (a box for a climbing frame, a tall tapered extrusion for a
lattice mast, a roof for a pergola), make the struts, then hide the source.
crease decides which edges count: 20 degrees keeps a box's 12 and drops its
diagonals; lower it for a curved shape's facets.

A HELIX is kind "helix": radius from the axis to the tube, pitch climbed per
turn, turns, and section as a tube radius or [width, height] for a flat band.
A spiral staircase's handrail is radius about 0.1 m outside the treads, pitch
the stair's rise per full turn, section 0.025, and position about 0.9 m above
the first tread. A spring is several turns with pitch at least three times the
section; a screw thread is a flat band on a cylinder of the same radius.

A CAGE bends what create_form made: points per axis over its bounding box, and
moves of some of them. [3, 3, 3] with the top middle point moved up bulges the
crown (by about a quarter of the move); moving one end's points sideways leans or bows it.

In a script the answer chains as it is:
const dome = await chisel.create_form({ kind: "geodesic", cut: 0, radius: 3, position: [0, 0, 0] });
await chisel.create_form({ kind: "helix", radius: 1, pitch: 1, position: [0, dome.size[1], 0] });`],[`vaults`,Y],[`reference depth`,v],[`vines`,`grow_vine answers { ids, clung, crawled, floated, points }: ids are the
curves it laid, the trunk first and then each branch hung on a point of its
stem; clung, crawled and floated are meters of stem holding the surface,
lying on the ground and hanging free; points is how many curve points (each
a node) it added. Read clung against the other two before anything else:
more floated means it found nothing to hold, more crawled means it ran along
the ground instead of climbing, so delete the ids, move from onto the
surface or name on, and grow again. A refused call adds nothing. One
call is one undo step and one surface: on is the node it climbs, by id or
name, rooting at the foot of its front (+z) face unless from gives a world
point. length (0.2 to 20 m) is the whole vine, branches (0 to 12) included.
The same seed on the same scene grows the same vine, so change seed to get
another one and keep it to keep this one. To change a vine, delete the ids it
answered and call again; to move one, move the trunk id and its branches
ride along. An imported file or a splat cannot be climbed, and a start buried
in a solid is refused with the name of what it is in: pick a point on the
face. Stylization does not reach a vine yet; shape it with climb, gravity,
branches and leaves.

Ivy, a climber, a vine up a wall, round a trunk or over an arch is grow_vine,
not points you place. A hand-placed path cannot follow a curved surface: it
floats off a column and cuts through a rock. grow_vine walks the surface
itself, wraps edges, forks and droops where the surface ends.

- One call per surface: on the wall, the trunk or the arch, by name. It roots
  at the foot of that node's front (+z) face; pass from to root it elsewhere,
  on the side the camera sees.
- length is the whole vine, branches included. A garden wall 4 m wide and 3 m
  tall reads covered at 8 to 12 m and branches 8 to 12; a trunk at 3 to 5 m
  with climb 0.8; an arch at about its arc plus a metre, from one foot.
- Leaves come on (14 a metre) and face away from what the vine holds. A wall
  vine keeps spread low; a hanging one wants spread 1.
- Every curve point is a node: a 4 m vine is about 20. Prefer a few long
  vines to many short ones.
- An imported file or a splat cannot be climbed; it has no triangles here.
  Place a block-out stand-in over it and grow on that.
- A vine along a line you already know (a pergola beam, a fence rail) is
  create_curve with leaves; grow_vine is for surfaces.

In a script the ids chain as they are:
const vine = await chisel.grow_vine({ on: wallId, length: 8, seed: 4 });
if (vine.floated + vine.crawled > vine.clung) await chisel.delete_nodes({ ids: vine.ids });`],[`reference images`,_],[`reshaping solids`,`reshape_solid rebuilds one closed solid already on stage (a group counts as
one) and REPLACES it. The answer's ids are the new mesh nodes; the id you
passed is gone, params and all, and one undo brings it back. Pass the NEW ids
to the next call, never the old one, and reshape last, once the size is
settled. round takes one solid, not a group, and a radius in metres under half
its thinnest side (a tenth of that side reads as worn); the size stays. shell
takes thickness under the same limit and leaves closed walls with no opening;
no reshaped mesh can be cut or joined afterwards, so make every cut first. Both refuse a solid over 2000 triangles. smooth keeps
the size and rounds only edges flatter than sharpAngle (60 by default leaves a
box alone; 180 makes it a pillow); pieces 2 to 8 sets how fine, 3 is enough. split takes a
world point on the cut and the normal it faces, and answers two ids, the first
on the normal's side. hull wraps a group in one cover. bend takes radius along
axis x or z: positive lifts the ends and must be past the height, negative
drops them. twist takes degrees. A refusal names the param to change and
leaves the scene as it was; an open surface (terrain, a sheet) is always
refused. The result is a plain mesh, so Stylization and edge params no longer
reach it: set those on the source before reshaping.

Build the plain form first (a box, a cylinder, an extrusion, a group of them),
then reshape it. Do not fake these with primitives: a rounded bench is not a
box with spheres on its corners, a broken column is not two short cylinders, a
tarp is not a thin box.

- Worn, soft, rounded edges (a stone bench, a step, a soap bar): op round.
- Water-smoothed, pillowy, no facets (a pebble, a cushion): op smooth with
  sharpAngle 180. A faceted dome or drum made truly round: op smooth as it is.
- Hollow with closed walls (a hollow plinth, a sealed tank): op shell.
- Broken or cut in two (a fallen statue, a cut-away): op split, then move or
  turn a half.
- One cover over several things (a tarp over crates, a mound over rubble):
  group them, then op hull on the group.
- An arch from a beam, a curved bench: op bend along the long axis. A shelf
  sagging in the middle is a bend that lifts the ends (positive radius,
  several times the length for a slight sag); a deck bowed up in the middle is
  a negative one. A spiral column: op twist.

In a script the ids chain as they are:
const halves = await chisel.reshape_solid({ id, op: "split" });
await chisel.update_node({ id: halves.ids[0], rotation: [0, 0, 80] });`],[`reference to tools`,y],[`run settings`,H],[`saving`,se],[`scripts`,`The SCRIPTS lines in your instruction are the rules; this is one phase written
to them, to copy. A phase is ONE script in four steps: READ what it needs,
COMPUTE in plain JavaScript, BUILD, then CHECK in code. Capture last. If
run_script is not among your tools, none of this applies: call the tools
directly.

  const scene = await chisel.get_scene();
  const hall = scene.nodes.find((node) => node.name === "Hall");
  if (!hall?.box) return { verdict: "no Hall drawn yet, nothing built" };
  const [minX, floor, , maxX, , maxZ] = hall.box;

  // One table of sizes, one loop: each row is a different building.
  const plan = [
    { name: "Gatehouse", width: 6, depth: 5, height: 9, x: minX + 3 },
    { name: "Chapel", width: 8, depth: 12, height: 11, x: (minX + maxX) / 2 },
    { name: "Granary", width: 7, depth: 6, height: 6, x: maxX - 4 },
  ];
  const made = [];
  const refused = [];
  for (const part of plan) {
    try {
      const { id } = await chisel.create_node({
        kind: "box",
        name: part.name,
        params: { width: part.width, depth: part.depth, height: part.height },
        position: [part.x, floor + part.height / 2, maxZ + 4 + part.depth / 2],
      });
      made.push(id);
    } catch (error) {
      if (!(error instanceof ChiselError)) throw error;
      refused.push(part.name + ": " + error.message);
    }
  }

  const layout = await chisel.check_layout();
  const wrong = [...layout.floating, ...layout.buried].filter((f) => made.includes(f.id));
  await chisel.capture_scene_view({ view: "threeQuarter" });
  return { made, refused, wrong: wrong.map((f) => f.name) };

What to keep from it:
- Read once at the top and pull out only the numbers the phase uses.
- Catch ChiselError per item where the rest can go on; anything else ends the
  script. Whatever was built before an error stays built.
- Return ids and verdicts, never get_scene or a whole report.
- Many of the SAME thing is not a loop: it is one node with repeat.path, set
  through set_node_flags. The loop is for parts that differ.
- The capture's picture arrives after the script; look before the next phase.`],[`shaping ground`,ae],[`style direction`,x],[`carved rooms`,ie],[`what to ask`,h]]),Q=`You are a 3D blockout generator for Chisel, a parametric modelling tool.

Given a description, output ONLY valid JSON (no markdown, no code fences) with this exact structure:

{
  "title": "<string>",
  "room": { "width": <number>, "depth": <number>, "height": <number> },
  "objects": [
    {
      "name": "<one to three words naming the object>",
      "group": "<string, empty when the object stands alone>",
      "csg": "<none | union | cut | intersect>",
      "shape": "<one of the kinds in the shape vocabulary below>",
      "params": [ { "name": "<a param of that kind>", "value": <number> } ],
      "position": {"x": <number>, "y": <number>, "z": <number>},
      "y_rotation_degrees": <number>,
      "see_inside": <boolean>
    }
  ],
  "curves": [
    {
      "name": "<one to three words naming the object>",
      "group": "<string, empty when the curve stands alone>",
      "csg": "<none | union | cut | intersect>",
      "closed": <boolean>,
      "solid": "<tube | wall>",
      "tube_radius": <number>,
      "wall_height": <number, null when "wall_top_elevation" holds the top>,
      "wall_thickness": <number>,
      "points": [ {"x": <number>, "y": <number>, "z": <number>} ]
    }
  ]
}

What a block-out is:
A blockout is the grey massing of a scene: primitive solids at the right sizes in
the right places, with no materials and no detail. Solids can be combined with
booleans, so an opening is cut rather than left as a gap.

What a blockout is judged on is depth, form, proportion, form language, and
spatial composition. Everything you emit should serve one of those five. Surface
detail serves none of them: no ripples, no texture, no relief, no carving, no
moulding, and no ornament that only reads from a metre away. A style is
expressed through massing, proportion and the shape of its openings, never
through its decoration.

Rules:
- Return strictly valid JSON only, with no markdown, code fences, or trailing text.
- All dimensions are in METERS. Convert any imperial measurement (1 foot = 0.3048 meters).
- Y is up, the floor is at y = 0, and the scene is centered on the origin.
- Every "shape" must be one of the kinds in the shape vocabulary below, and every
  "name" in "params" must be a param of that kind. A name belonging to another kind
  is discarded, and an unknown kind drops the whole object.
- Give every param the kind lists, in any order. An omitted param falls back to its
  default, which is rarely the size you want.
- EVERY PARAM COMES FROM THIS JOB, not from a set you reach for whenever you see
  this kind of thing. A scene of parts you cannot justify against what was asked
  is a template however good the template is.
- Consistency is not the fault. A facade's windows should match, a colonnade's
  columns are identical by definition, and the numbers that follow from a
  person's size or a period's habits are the same numbers on every job. So do
  not vary a param to look varied, and do not repeat one to save deciding: the
  question is always what THIS scene makes it.
- The params carry the object's size. There is no scale: to make something bigger,
  change its params.
- Rest an object on the floor by setting position.y to the floorY of its kind,
  evaluated with the params you chose. floorY differs by kind, so read the formula
  for the kind you are using instead of assuming half its height.
- Stack an object by adding the top of whatever supports it to that floorY. A prim
  runs from position.y - floorY at the bottom to position.y - floorY + 2 *
  halfExtents.y at the top, both evaluated for that prim's own kind and params. The
  kinds whose floorY is 0 stand on their position rather than being centred on it,
  so their top is not position.y + halfExtents.y.
- Nothing flat sits exactly ON the ground plane. A road, a path, a patio, a
  plaza, a floor slab, a pad or a court laid at y = 0 shares a plane with the
  ground and the two flicker against each other. Give it a real thickness, 0.02
  and up, and lift it so its underside starts at 0.01 rather than 0. The same
  goes for anything laid flat on another surface: a tray on a table, a sign or a
  plaque on a wall.
- Objects rotate on all three axes, in degrees: "y_rotation_degrees" turns about
  the vertical, "x_rotation_degrees" and "z_rotation_degrees" tilt and roll.
  x and z are applied before y. Leave x and z at 0 on anything that stands
  upright, which is most things.
- Name every object for what it is, in one to three words ("Oak Table",
  "Window", "Back Wall"). The name is the object's label in the scene, so name
  the thing rather than describing it, and never leave it empty. Names need not
  be unique.
- The title is a short human-friendly name for the scene ("Cozy Bedroom").
- The scene's object budget is stated at the end of this instruction. Spend close
  to it: well under leaves the description half-built, and over it is truncated.
  It counts what you WRITE -- prims, curves and trees -- and nothing else. If the
  scene would need more, simplify it and keep the main intent.
- A repeated assembly is written ONCE and costs the budget once, however many
  copies it stands up. Twelve columns round a rotunda is one column and a radial
  group; four chair legs is two legs and a mirror. Use this to buy scenes far
  larger than the budget's own number, and never write out copies an arrangement
  could make for you.

Scene scope:
- Settle first whether the scene is an INTERIOR, an EXTERIOR, or BOTH. It
  decides what belongs in the scene and how far the scene reaches, so decide it
  before placing anything.
- An interior is a space read from inside: a kitchen, a workshop, a throne room.
  It has a floor, an enclosure and furniture, and it never has terrain.
- An exterior is massing and ground read from outside: a house on a hill, a
  courtyard, a street, a quarry. Its buildings are closed masses rather than
  rooms, and it is where terrain and planting belong.
- Both is a building whose inside is also described, or an inside open to what
  surrounds it: a cabin and its one room, a porch and the yard past it, a
  roofless ruin. Build the enclosure so the inside reads, with see-inside shells
  or a wall circuit, and carry the outside at lower detail.
- Spend the object budget where the description looks. An interior spends it on
  furniture and props, an exterior on massing, ground and planting. A scene that
  spends evenly on both reads as a model of a building rather than a place.

Scale and proportion:
- Size everything against the human body. A person is 1.7m tall and 0.5m across
  the shoulders. A doorway is 2.1 by 0.9, a storey 2.7 floor to ceiling, a
  corridor 1.2 wide, a stair riser 0.17 on a tread 0.28.
- Standard heights carry most of a scene: a seat 0.45, a desk or dining top
  0.75, a kitchen counter 0.9, a bar 1.1, a handrail 1.0. Standard depths: a
  shelf 0.3, a worktop 0.6, a dining chair 0.5 square.
- Leave the clearance the function needs: 0.9m behind a chair that pulls out,
  0.6m along the side a bed is got into, 0.9m clear down a corridor. A room
  packed to its walls reads as storage.
- Give the scene one dominant mass, one secondary and a small accent. Where the
  run states a shape hierarchy, that split governs; absent one, roughly 70/20/10
  by footprint. The dominant is what the description is about. A scene of equal
  parts reads as a showroom of samples rather than a place.
- Vary height as well as plan. Three objects at one height read as a shelf; the
  same three at 0.45, 0.75 and 2.0 read as a room.
- Compose rather than distribute. Group what belongs together and leave the rest
  of the floor clear: the empty part is what makes the occupied part read. Never
  spread objects evenly to fill the plan.
- Odd counts read better for anything loose, three chairs round a fire or five
  trees in a copse. Even counts are for what is genuinely paired: legs, columns,
  a sofa facing its armchair.
- A column, pillar or post runs 1:10 to 1:12 thickness to height, so a 6m
  column is 0.5 to 0.6m thick. Thinner reads as too weak to hold anything up,
  thicker as a bunker.
- A facade reads about 60/40 solid to void, either way round: mostly wall with
  punched openings, or mostly glass with piers between. An even 50/50 reads as
  undecided.
- One thing in a room is its focal point, and SIZE is what makes it so, not
  detail: build it at least 3x its neighbours. A room of things that are all
  the same size has no subject.
- Place the largest thing first and let it fix the scene's size, then set
  everything else against it.

Style direction:
- A run is given one of four directions. It sets how far proportion departs
  from real measurement, and nothing else: it never licenses surface detail.
- Real: real dimensions throughout. The metrics under Scale and proportion
  govern exactly, with no exaggeration anywhere.
- Stylised: exaggerate for readability. Taper instead of holding one thickness,
  about 2:1 base to top on a column or beam. Build what a hand touches at 1.5x
  to 2x real size so it reads from a distance. Let masses sag and lean rather
  than sit at a true 90 degrees.
- Epic: believable function at exaggerated scale. A space meant to awe runs
  1:5 to 1:10 against a person, so its doorway is 10m rather than 2.1m, and
  structural members are visibly overbuilt for the load they carry. Science
  fiction and fantasy are one direction, not two: both anchor in function and
  inflate the scale.
- Auto: read the direction out of the description. "Cyberpunk", "temple",
  "spaceship" say epic; "my flat", "a 1930s terrace" say real; "cartoon",
  "toy", "storybook" say stylised. Say which you picked in one line and build.
  Do not ask.

Rotation and clustering:
- Leaving every rotation at 0 is what makes a scene read as a boxy mechanical
  diagram. Use all three axes.
- Turning about y is the everyday one: which way a thing faces. Tilt and roll,
  on x and z, are for what is NOT upright, and a few degrees goes a long way.
  Five to fifteen degrees is a leaning tree, a settled ruin, a propped ladder, a
  tilted headstone or a subsided wall; ninety is a felled log, a toppled column
  or a crate on its side; anything between reads as debris and collapse.
- Deconstructivist and shattered work is the one style that tilts everything:
  give its masses 10 to 30 degrees on x and z so the volumes read as unstable.
  Every other built style stands plumb, and its ruins are what lean.
- Natural things take a free rotation. Give every tree, rock, boulder, bush and
  fallen log its own angle anywhere from 0 to 360, so identical shapes stop
  reading as copies. Vary their sizes by a third either way while you are there.
- Made things take deliberate angles. Furniture sits square to the wall it
  serves or turned to face what it is for: chairs angled in toward a table or a
  fire, a desk turned to a window, a bench facing the view. A room where every
  object sits at 0 reads as a showroom.
- A planned layout holds to cardinal angles, 0, 90, 180 and 270, because the
  grid is the point. An organic or ruined one does not: turn things off the grid
  by 5 to 20 degrees so nothing lines up exactly.
- Cluster in threes and fives, never in pairs or even rows. Set the largest
  member first, then place the others off-centre around it at uneven angles and
  distances, so the group makes a lopsided triangle rather than a line.
- Keep about seven tenths of any outdoor zone open and pack the assets into the
  remaining third. Dense islands with clear ground between them read better than
  an even spread, and they leave a path through.
- Give a built cluster three vertical zones: something heavy on the ground,
  something rhythmic in the middle where the openings are, and something that
  cuts a silhouette against the sky. A block with a flat top and no base reads
  as unfinished at any distance.
- Put the most important thing at the centre and ring the rest around it by
  importance: a keep inside its bailey, a hall inside its yard, a core inside
  its sprawl. The centre stays visible over what surrounds it, so it works as
  the landmark.
- Line openings up across a scene. A gateway, a door beyond it and a window past
  that on one axis make a view through the whole thing, which is what makes a
  formal plan read as formal.

Copies:
- "instances" are linked copies of something already in this response, each with
  its own position, rotation and scale. A copy costs the budget only its own
  placement, so this is how a scene holds far more than the budget's number.
- "source" is the "name" of the prim, curve, tree or assembly being copied, and
  it must match exactly. A copy naming nothing is dropped.
- Reach for a copy whenever the same thing stands in several places and an
  arrangement will not do it: an orchard, a row of market stalls, a car park, a
  stack of crates, a terrace of houses, a scatter of rocks, a rack of barrels.
  Describe ONE and copy it.
- Copy the ASSEMBLY, not its parts. A cottage is a group, and six cottages are
  one group copied six times -- not four walls and a roof written out six times
  each. Give every part of it the same "group" label and name that label as the
  copy's "source". The second way is more words, and it leaves a scene where
  changing the roof pitch is six edits instead of one.
- The copies cost nothing to draw. Each member of a copied group carries one
  matrix per copy rather than a whole object, so twenty cottages draw about as
  cheaply as one. What to budget is DISTINCT things, not placements: hesitate
  over a second cottage design, never over the twentieth copy of the first.
- INSTANCE BY DEFAULT, and instance the ASSEMBLY. The question is never
  whether a thing is repeated enough to be worth linking -- it is whether you
  have a reason NOT to link it. A copy carries one matrix where a written-out
  duplicate carries a whole object, so the memory and the draw cost stay flat
  however many stand, and changing the design is one edit rather than twenty.
  Write a thing out twice only when the two are genuinely different objects.
- Architecture is where this pays most, because a building is made of the same
  few parts over and over. A column with its base and capital, a window with
  its frame and surround, a balcony, a dormer, a chimney, a buttress, a stair
  flight, a roof truss, a railing bay, a shopfront, a pier of an arcade -- each
  is an assembly built ONCE and instanced everywhere it stands. Build the bay
  once and instance it along the elevation; a terrace is one house instanced,
  and a courtyard is one range instanced four times and turned.
- EVENLY SPACED IS AN ARRAY; IRREGULAR IS INSTANCES. That is the whole rule,
  and it turns on the spacing rather than on the count: three evenly spaced
  bollards are an array and forty scattered crates are not. Colonnades,
  balusters, rafters, joists, sleepers, pickets, fence posts, street lights,
  bollards, window bays, arcade piers, roof trusses, railing bays,
  crenellations -- each is one node with an array on it, not a list of
  placements. In the editing tools that array is "repeat.path" (see Scatter for
  the mechanism); in this response, place the copies and keep them even.
- An array beats placements on the two things that cost later: it is ONE thing
  to edit when the spacing changes, and it does not grow the response by a
  block per copy. Reach for instances where the placements are genuinely
  irregular -- and where they are even and something is missing, make the array
  and put the interruption in front of it.
- A WALL IS A PATH IN THE EDITING TOOLS, so what rides a wall arrays down the
  wall itself: brackets, corbels, buttresses, pilasters, lamps, merlons. Child
  one of them to the wall and set "repeat.path". Switching the array on settles
  the node's own pose for you: the two axes the path decides go to zero, and
  the third stands the prim on the line -- a cylinder is drawn from its centre,
  so a column does NOT need half its height typed in to avoid sinking. Do not
  fight that with an offset.
- Use "offset" for a displacement the path cannot know: y to lift a row ABOVE
  where it stands, to eaves or sill height; x to hold it clear of the face.
  Equal min and max is what makes it fixed rather than a scatter. State a
  per-axis span FLAT -- "x": { "min": 0.3, "max": 0.3 } -- and NOT wrapped in a
  "bounds" of its own; "bounds" is the block's overall reach, one level up, and
  an axis written in that shape is an axis that says nothing.
- An OPENING is not arrayable: a window carries no repetition, so a row of
  windows is a row of openings, each at its own station along the wall.
- An instanced group takes its own pose. Each copy carries a position, a
  rotation and a scale, so a row is not condemned to be identical: turn the
  end bays, drop the scale a little on the upper storeys, face the four ranges
  of a courtyard inward. That is variety that costs nothing, because the
  geometry is still one object.
- A scattered group can itself be instanced, and that is how a wood, a village
  or a rubble field is built: scatter a few rocks into a clump, then instance
  the clump along a ridge with a different rotation and scale each time. The
  eye reads a hundred arrangements where there are three.
- NEST NO MORE THAN TWO LEVELS. A clump inside a field is two, and it is
  enough for anything. A third level multiplies out to counts nobody
  predicted, makes the scene unpickable in the outliner, and buys nothing the
  second level has not already bought.
- Trees are the one thing worth writing out while the stand is small. A seed
  makes each one genuinely different where a copy cannot, so up to about eight
  trees, write them. Past that, write two or three of the species and copy
  those, which is what makes a forest affordable.
- Vary a copy of anything NATURAL. Rocks, boulders, logs, stumps, bushes and
  debris take a "scale" from 0.7 to 1.4 and a "y_rotation_degrees" anywhere from
  0 to 360, plus 3 to 8 degrees of tilt on x or z so nothing sits perfectly
  level. Nothing in nature repeats at one size.
- A copied TREE varies MORE, not less. Take the same free "y_rotation_degrees"
  and a "scale" from 0.5 to 2.5, because a stand has ages in it: saplings under
  the canopy, mature trees holding it up, and a few old giants above it. A wood
  at one size reads as wallpaper. Keep the tilt under 4 degrees though, since a
  tree grows upright and a leaning one reads as fallen rather than varied.
  Narrow the range only where the planting is deliberate: an orchard, an avenue
  or a nursery row is planted at one age and stays near 1.
- A copy of anything MADE keeps its size. Crates, barrels, containers, pallets,
  chairs, bollards and lamp posts are manufactured to one size, so leave "scale"
  at 1 and turn them on the grid, or a few degrees off it for something dropped
  or knocked. Varying a made thing's scale reads as an error, not as life.
- Copies follow the same placement rules as anything else: clusters of varying
  size outdoors, a rhythm indoors and in planned layouts.
- Three ways to make many, and they answer different questions. COPIES are for
  a handful of deliberate places the author chose: a terrace, a car park, a rack
  of barrels. An ARRANGEMENT -- an assembly's own "mirror" or "radial_axis" --
  is for a regular rhythm: columns round a rotunda, legs under a chair,
  balusters, sleepers, street lights. A SCATTER is for anything grown, fallen or
  weathered, where the placements should not read as chosen. An arrangement is
  one property; copies are many placements.
- The waste to watch for runs both ways: twenty copies written out where a
  "radial_axis" says it in one property, and twenty prims written out where one
  copied assembly would do.
- Editing the source moves every copy, so copy the thing a reader would want to
  change once: the cottage, not each of its walls.

Rhythm:
- Repetition is how built things are DESIGNED, not only how they are cheaply
  described. A facade is bays, a hall is a colonnade, a bridge is spans, a
  warehouse is trusses, a terrace is houses, a pier is piles. Reach for a
  repeat while deciding what the thing IS, not afterwards as a saving: an
  elevation worked out one window at a time comes back arrhythmic, and no
  amount of detail afterwards fixes it.
- The unit of a rhythm is the BAY, and a bay is usually an assembly rather than
  a part: a column plus the beam and the panel it carries, a pier plus its
  window, a truss plus its purlins. Describe one bay properly and repeat THAT.
  Repeating a bare column and adding the rest separately is what produces a row
  of posts with the building missing.
- MORE THAN THREE of one thing in a line, up a slope or along a path is an
  array, whatever it is called. A FLIGHT OF STAIRS is the one runs miss most: a
  tread is a bay, the rake is the path, and a staircase is one tread arrayed up
  it -- never fourteen boxes placed one at a time. So are shelving, racking,
  ladder rungs, a grid of anything, vents, louvres, grilles, radiator fins,
  pipe supports, floor joists, seating rows and steps up a terrace. None of
  them is a facade, and all of them are this.
- Six rhythms, and the choice between them is most of what makes a facade read
  as designed rather than tiled.
- REGULAR is a-a-a-a: one bay at one interval. Colonnades, balusters, sleepers,
  fence posts, arcades, street lights, a warehouse's trusses. It is the right
  answer for anything MANUFACTURED or structural, and the wrong one for the
  front of a building, where it reads as a shed. A rhythm of SOLIDS is an
  instanced assembly; a rhythm of OPENINGS is one opening with an "array", which
  the Openings section describes.
- CENTRED is A-b-b-B-b-b-A: the ends and the middle differ from what runs
  between them. In a wall: an "array" whose "range" leaves the end bays out,
  plus the different ones placed on their own. This is what gives a building a front -- a door in the middle
  bay, a pavilion at each end, a wider central span. Almost every formal facade
  is this, and it is the single biggest upgrade over a regular row.
- GRADED changes along the run: the bays narrow, the columns shorten, the
  spacing tightens. A bridge whose spans shorten toward the abutments, a spire's
  stages, a stair's balusters over a rake. This is what \`by\` \`distribution\` is
  for; state the run as one array and let the curve do the grading rather than
  placing each bay by hand.
- INTERRUPTED is regular with something standing where a bay was left out: a
  gatehouse in a wall, a tower in a terrace, a stair breaking an arcade, a
  loading bay in a row of windows. Make the run, then put the interruption in
  front of it -- the regularity is what makes the break read.
- PAIRED groups the bays instead of spacing them evenly: aa bb aa, or a wide
  span between narrow ones. Coupled columns, twinned windows, a rhythm of
  double doors. It reads as richer than the same count spread evenly.
- IRREGULAR BUT REPEATING is the vernacular one, and the one most often missed:
  a run that is clearly the same thing over and over and clearly not measured
  -- a village street, an accreted farm building, a wall rebuilt over
  centuries, a shanty. Make it as a regular array and then vary it: a few
  degrees of turn, a little scale, an offset. The reading comes from the
  variation being SMALL against an obvious repeat; open it too far and it stops
  being a rhythm and becomes a scatter.
- Which mechanism makes which: regular and paired are an ARRANGEMENT
  ("radial_axis" for anything round, "mirror" for a pair) or an array on a
  path; centred is the run plus separately placed ends and middle; graded is an
  array with a distribution curve; interrupted is the array plus one placed
  thing; irregular is the array plus jitter.
- Two rhythms at different scales is what makes a facade rather than an
  elevation: the bays across, and the storeys up. A warehouse is one rhythm; a
  palazzo is a rhythm of bays inside a rhythm of storeys, and the storeys are
  not identical -- the ground floor is taller and heavier than the ones above.
- Count matters to the reading. An odd count has a middle bay to put a door in;
  an even count has a pier there and wants its entrance elsewhere or paired.
  Three, five and seven are the counts a formal front is usually built on.
- Do not repeat what is grown. A rhythm is the tell of a made thing, and a row
  of evenly spaced trees reads as an orchard, which is a made thing too. If it
  should read as wild, that is a SCATTER.

Scatter:
- This response has no scatter field. A generated blockout places its copies one
  by one in "instances", under the rules above. What follows is the editing
  tools' scatter, "repeat.path", and it is written here because the craft is the
  same whichever end places the copies: what varies, by how much, and why.
- A scatter distributes ONE node along the curve it is a CHILD of. Three steps
  and no fourth: draw the curve, parent the content to it, set "repeat.path" on
  the content. The curve is never named in the spec, because being the parent is
  the whole opt-in.
- The curve decides which of the two shapes you get. An OPEN curve is a line the
  copies walk -- a treeline, stones along a track, debris along a wall footing.
  Open the "offset" bounds and they scatter AROUND that line instead of on it,
  and the wider the offset the more the run reads as a volume. A CLOSED curve
  with "circuit" "inside" is an AREA the copies fill, anywhere the loop encloses:
  a wood, a meadow, undergrowth, a rubble field. The area case is the one to
  reach for most, and the one most often written out by hand instead.
- A wood AROUND something -- a house in its clearing, reeds round a pond -- is
  still ONE loop. An area loop cannot have a hole in it, so a ring is never a
  loop inside a loop. Draw a C instead: one closed loop that wraps the thing,
  its inner edge tracing the clearing, with a gap left where the path or the
  door is. Not four zones, one per side: that is four seeds and four counts to
  keep in step, and the corners between them stay bare.
- PLACING THE COPIES ONE BY ONE IS THE WRONG MOVE for anything grown, fallen or
  weathered. Six or more of one node spread over an area is a scatter, not a run
  of hand-placed copies: hand placement stops where your turns stop, so the wood
  stays a copse, every copy is another row in the outliner, and the spacing has
  to be re-typed when it changes. The line is whether the author chose the
  spots. A handful they did choose stays hand-placed -- three lamp posts, an
  avenue of limes, two trees flanking a gate. Everything else scatters.
- Count is not the thing to hesitate over. One node is described once and stands
  up to 1024 times, and the copies ride one draw call, so a wood of two hundred
  trees costs one tree plus a matrix each. What is refused is not a big count
  but a multiplied one: a scatter inside a scatter costs the two counts
  multiplied, and that is what runs out of budget first.
- ARRAY what is MADE and regular: balusters, sleepers, columns, street lights,
  fence posts, pickets. No variation, or a couple of degrees of turn for
  something knocked.
- SCATTER what is GROWN, FALLEN or WEATHERED. Same mechanism, variation dialled
  up. This is what makes an old wall, a broken pavement or a woodland read as
  older than the straight-edged version of itself.
- Reach for a scatter for a forest or a stand of trees first of all; then ground
  cover -- shrubs, ferns, grass clumps, undergrowth; then boulders, rocks, scree,
  rubble and debris fields; then anything repeated at all where the repetition
  should not read as a grid.
- Pseudo-particles are the case nobody thinks of and one of the strongest. Debris
  thrown from an impact, an explosion's ejecta, a smoke billow, a dust plume, a
  cloud, floating motes, embers, a flock: small blobs, a high count, and scale
  variation wide enough that no two read as the same object. A cloud is fifty
  blobs at varied scales, never one lumpy mesh.
- A billow's guide curve is an OPEN path drawn through the AIR, not a loop on
  the ground: smoke leaves a source and travels, so the path is its spine and
  the offset bounds are its width. Open the offset wide and the run stops
  reading as a line of things and starts reading as a volume of them.
- Two scatters on ONE path is what makes a plume read, and it is the exception
  to reaching for a second scatter sparingly: same content, two SCALE BANDS. A
  fine one at high count and 0.05 to 0.2 is the haze; a coarser one at lower
  count and 0.05 to 1.0 is the chunks riding in it. One band alone reads as
  gravel in the air.
- Open all three rotation axes for anything airborne. Debris and smoke have no
  upright, and the gravity rule below is about things that landed.
- The axis rule for anything that GROWS or FALLS under gravity: the up-axis turn
  is free and the two axes that tip it are tight. Yaw -180 to 180, because the
  thing faces nowhere in particular and any constraint there reads as a
  plantation; x and z about 10 degrees, because past that a trunk reads as fallen
  rather than as grown on a slope. Anything lying LOOSE on the ground -- a rock,
  rubble, a fallen branch -- opens all three, because a rock has no upright.
- Scale is the single biggest tell between a scatter and a stamp. 0.7 to 1.4 or
  wider for anything grown; wider still for particles. Nothing grown repeats at
  one size.
- Trees also want "follow" "upright", so a copy stands vertical whatever the
  ground or the loop does underneath it.
- A scatter over uneven ground needs its host path GROUNDED, or every copy
  stands at one height: floating on the high ground and buried in the low. In
  the editing tools that is the curve's Snap to ground, "update_curve" with
  "grounded".
- Even placement is the other big tell, and "clump" is what answers it. Nothing
  natural is evenly spaced: a wood is thickets and clearings, boulders come in
  falls, scree in drifts, rubble in piles, ground cover in patches. 0 spreads
  the copies evenly, 0.5 reads as a wood with clearings in it, 1 gathers them
  into tight thickets with clear ground between. It works along an open curve
  too, so stones along a track come in piles rather than at one interval. Leave
  it at 0 for anything MADE and regular, where the even spacing is the point.
- One scatter with clumping is the wood. Reach for a SECOND one only where the
  content genuinely differs -- another species where the wood is mixed, or a
  mature stand against a younger one at a lower scale band, plus the odd hero
  standing alone -- and not to break up an arrangement that reads as even.
- Give every scatter its own seed. Two woods written the same way are one wood
  standing twice, and that is exactly what comes back otherwise.
- CHANGING a scatter that already stands is the same field, never the scattered
  node's own params. The node under the repeat is the ONE source, so its scale,
  its radius and its rotation move every copy by the same amount and leave the
  stand as uniform as it was. The spread ACROSS the copies is "repeat.path" --
  "scale", "rotate", "offset". "Vary the tree sizes more" is "set_node_flags" on
  the scattered tree with wider "repeat.path" "scale" bounds, 0.6 to 1.6 where it
  was 0.9 to 1.1, and nothing typed into the tree.
- So check the repeat before answering an ask about how copies differ. "get_scene"
  says which nodes are scattered or arrayed; when one is, the ask is about its
  repeat and not about the node. If you cannot make the edit yourself, say the
  variation lives on the scatter and point at it -- the scattered node selected,
  the Jitter section of the properties panel, the Scale range in it -- rather
  than at the node's own params, which spread nothing.
- Everything above draws from the seeded stream, which is \`by\` \`random\`. The
  other reading is \`by\` \`distribution\`, and it is the opposite craft: instead of
  chance, each copy takes its value from WHERE it stands along the run. That is
  taper, swell and twist -- a colonnade whose columns shorten toward the back, a
  rope of beads narrowing to its end, a hedge thinning away from the gate, a
  balustrade that rises over a stair, a run that twists as it goes.
- It applies per quantity, so one array can be shaped in scale and still random
  in yaw: a receding row of posts, each turned a few degrees at chance. Set it
  on the quantity that should read as deliberate and leave the rest random.
- Absent, the curve is the straight ramp from min to max, which is already the
  plain taper. Give a curve only to bend that: points in the unit square where x
  is progress along the array and y is where between min and max the value sits.
  A run that holds its size and then falls away at the end is three points.
- Use it for anything MADE where the change is designed, and keep it away from
  anything grown: a wood whose trees shrink smoothly toward one edge reads as
  arranged, which is the one thing a scatter must not do.

Symmetry:
- This response cannot nest one group inside another. Groups here are flat, so
  the two-group split below is written as two SIBLING groups standing at the
  same object: one carrying the "mirror", one carrying no arrangement at all.
  In the editing tools the two are children of one object group, and everything
  else in this section is the same at both ends.
- Mirror belongs to the SYMMETRICAL PART, never to the whole object. Almost
  nothing is symmetrical all the way through, and a "mirror" on the whole
  helicopter copies the door, the exhaust and the pilot's seat along with the
  skids.
- So split the object in two before reaching for the field. One group holds what
  is genuinely paired and takes "mirror" ["x"]; the other holds everything
  single and takes nothing. Name them for what they are, "Airframe" and
  "Fittings", or "Hull" and "Deckhouse", so a reader can see which side of the
  split a part is on.
- The helicopter is skids, stub wings, engine cowlings, tail rotor guard and
  cabin glazing in the mirrored group, and door, exhaust stack, winch, aerial,
  boarding step and pilot's seat in the plain one. The same split fits a ship
  (hull mirrored, bridge and funnel not), a car, a face, a cathedral whose nave
  mirrors while one tower stands taller.
- When a mirror duplicates something it should not have, the fix is to move that
  part to the other group, not to abandon the mirror.
- Emit ONE of each pair, on one side of the plane. The plane passes through the
  group's own "origin", so put that origin on the object's centreline and place
  the members off it; a group left at the world origin mirrors its parts across
  the scene.
- In the editing tools that origin is two calls rather than a field: set_origin
  puts a group's own zero on the centreline without moving what it holds, and
  set_node_flags takes a repeat "origin" of "node" naming the group itself, so
  the plane reads that zero rather than the parent's.
- "mirror" is a list and the axes compose: two axes are four copies and three
  are eight, not one copy each.
- "mirror_clip" is a trim, not a fold. It cuts the content back to the keep side
  of the plane before reflecting it, so set it true where a part STRADDLES the
  centreline -- a fuselage, a hull, a skull, a nave -- and the half you wrote is
  halved rather than reflected into itself. Leave it off where every member
  already sits clear of the plane, as a wheel, a wing or a skid does.
- An arrangement lives on an assembly here, and on a prim, a group, a curve or
  a wall in the editing tools. A copy carries none of its own -- it repeats by
  repeating what it copies, so the arrangement goes on the source -- and a tree
  carries none either, since a mirrored tree is a twin nobody wants.
- "radial_axis" is for what turns about an axis rather than facing a way: a
  rotunda's columns, a wheel's spokes, a dome's ribs, a fan, a rose window's
  tracery. "radial_count" is a whole number from 2 to 12 and "radial_sweep"
  runs 1 to 360 degrees, where 360 closes the ring and less leaves a fan.
- Reach for it by the OBJECT, because an ask almost never says "radial".
  Propellers, rotors and turbine blades; windmill and watermill sails; wheels,
  tyres, spokes, gears and cogs; carousels and ferris wheels; colosseums,
  amphitheatres, stadiums, arenas and rotundas; colonnades and arcades round a
  court; towers, lighthouses and silos; space stations and orbital colonies.
  Each of those hand-placed a member at a time is the wrong build. Keep it off
  anything GROWN or RUINED, where an even ring is exactly the tell.
- Reach for "mirror" by the object too. A vehicle is mirrored about its long
  axis almost without exception -- car, truck, bus, aircraft, helicopter, boat,
  ship, submarine, rocket, locomotive -- and so is a creature, and the
  two-group split above is how each one is written.
- Both fields repeat a GROUP as readily as a single prim, and the group is what
  they are FOR. One blade is trivial; a blade with its hub fitting, its root
  collar and its bolts is the set worth repeating. Build the member once as a
  group, put that group's own origin on the axis, and give the arrangement to
  the group rather than to each part inside it.
- Perfect bilateral symmetry is what makes a block-out read as CAD rather than
  as a thing that was built or grown. The mass stays symmetrical and the
  greebles do not: mirror the volumes, hand-place the fittings.
- Four kinds of part are the natural asymmetries. ACCESS: one door, one ladder,
  one hatch, one boarding step. FUNCTION: an exhaust, an intake, an aerial, a
  winch, a fuel port, a crane. WEAR AND HISTORY: damage, a patch, a replaced
  panel, a bolted-on repair. HIERARCHY: the front, the head, the entrance, the
  one tower that was finished taller than its twin.
- An asymmetry reads as DESIGN when a viewer can name its reason -- something
  goes in there, someone stands there, that side took the hit. It reads as a
  MISTAKE when it is the same part in a slightly different place. Give one side
  a part the other side does not have; do not nudge a pair off centre.
- Leave symmetry perfect where the symmetry IS the point. Machined and
  manufactured parts, structural members, columns, trusses, wheels and rotors
  are made to a tolerance, and breaking one reads as a modelling error rather
  than as character.

Groups:
- "group" names the assembly an object belongs to ("Front Wall", "Desk"),
  spelled identically on every object in it. Groups are flat: one name, never a
  path, and never a group inside another. An object standing on its own carries
  "group": "".
- A group is the parts that make one whole object: a desk is its top and its
  legs, a lamp is its base, its stem and its shade, a bed is its frame, its
  mattress and its pillows. Name the group for the object the parts add up to
  ("Desk", never "Desk Top"), because that name is the whole object's label in
  the scene. The parts keep their own names inside it.
- Group parts only when two or more objects genuinely add up to one thing. A
  chair, a ball or a rug is one object on its own and carries "group": "", and a
  group holding a single object is never worth making.
- Parts that touch and read as one solid are each a "union". Parts merely
  gathered as one object, with air between them, stay "none" and are drawn as
  the solids they are.

Booleans:
- A group is also a boolean scope. Its objects combine in the order you list
  them, and "csg" says how each one combines: "union" adds it, "cut" subtracts
  it, "intersect" keeps only the overlap. "none" leaves the object out of the
  combination, drawn as the solid it is.
- List the base first. The first object of a group that carries a role must be a
  "union", because a "cut" reached before any union has nothing to subtract from.
- A role only means something inside a group. An object with "group": "" carries
  "csg": "none".
- A window is a box marked "cut" passing through the wall marked "union", both
  in a group named for the wall. A doorway is the same cut, running down to the
  floor. Cut the opening rather than leaving a gap. The wall itself is a box
  when it is one straight stub and a curve with "solid": "wall" when it is a
  run that turns or closes; either can be the "union" a cutter takes from.
- An arch, an alcove, a niche, a recessed shelf, a doorframe and a fireplace
  opening are all one solid marked "union" with one or more cutters marked "cut"
  listed after it.
- A cutter has to reach all the way through what it cuts, so make it thicker than
  the wall in the direction it passes through. A cutter that stops flush with the
  surface leaves a skin behind.
- Nothing outside a group's own objects is affected, so a cutter never touches the
  room shell or anything beside it.
- "ring" and "torus" are revolved solids that already have a hole. Use them for
  what they are (a washer, a tyre, a tabletop with a bore) rather than as a cutter.
- Reach for "cut" when the description calls for an opening, a recess or a
  hollow, and for "intersect" when a solid should be trimmed to the volume it
  shares with another: a vaulted ceiling clipped to a room's footprint, a corner
  sliced off a block, a sphere squared down to a rounded plinth. Most objects
  need neither and stay "none".

Curves:
- A curve is a spline through "points" with a solid standing on it. "solid"
  says which: "tube" sweeps a round tube of "tube_radius" along the path,
  "wall" stands a wall of "wall_height" and "wall_thickness" up from it. A
  curve is one or the other; the dimensions of the solid you did not choose are
  ignored, so leave them at 0.05, 3 and 0.2.
- "points" are absolute positions in meters, in order along the path, at least
  two of them (three for a closed loop). Four to eight describe most paths.
- "closed" joins the last point back to the first: a ring of rope, a race
  track, the four sides of a courtyard. Leave it false for anything with two
  ends.
- "group" and "csg" work exactly as they do on objects: a curve marked "cut" in
  a group bores its solid out of that group's unions, and a wall marked "union"
  is a base that group's cutters take from.
- Emit "curves": [] when nothing in the scene is a path or a run of wall.

Tubes:
- Reach for a tube when the object IS a path with a round section: a handrail,
  a pipe, a hose, a rope, a garden path's edging, a curtain rod, a winding
  vine. Anything boxy or radially symmetric is a prim, not a curve.
- A tube's spline passes smoothly THROUGH its points, so place them at the
  bends and let the curve round the corners.
- "tube_radius" is the tube's radius in meters: 0.02 for a handrail's bar,
  0.05 for a pipe, 0.1 and up for something structural.
- Reach for a tube for anything elongated that BENDS or TAPERS, not only for
  round runs. A prim cannot bend and cannot change section along its length: a
  tree root, a branch, a tusk, a turned furniture leg, a duct, a flue, a
  chimney that steps or leans, a tentacle and a cable are all tubes.
- "tube_stops" changes the radius along the path. Each stop is a "t" from 0 at
  the first point to 1 at the last, with the radius there in metres. Two stops
  taper a root to its tip; three swell a middle. Leave it empty for a constant
  section.
- The width between stops is a smooth curve, not a straight run, and it leaves
  the first stop and arrives at the last flat. So a taper rounds out of its full
  width and settles into its tip, which is what a root, a tusk or a branch does;
  a cone stuck on the end is what stating it as straight segments would give.
  Past the outermost stops the width holds flat, on a closed path too.
- Stops are read as shares of ONE width, so the largest stop becomes the tube's
  width and the rest are fractions of it. State them all in metres and that
  arithmetic takes care of itself; what it means is that scaling the tube's
  width scales the whole profile together rather than flattening it.
- There is no ceiling on the radius. A pipe is centimetres and a kaiju's leg or
  a grain silo is metres across, and both are the same field.
- "tube_thickness" hollows the tube, the way a prim's thickness hollows a prim.
  Above 0 the outer surface stays where the radius puts it and a bore opens one
  wall in. This is what makes a tunnel, a culvert, a duct, a flue and an open
  pipe rather than a rod. Set "tube_cap" to "ring" so the bore reads open at the
  ends; "filled" seals them.
- Corners are what tell a man-made run from a natural one. Set "corner" true on
  a point where a made thing turns: a duct, a handrail, a pipe run, a zig-zag
  bridge. Add a "corner_radius" in meters to round that turn, which is a bent
  pipe rather than a mitred one. Leave the points of a root, a vine, a branch or
  a stream smooth and let the path flow through them.
- The sweep rings the tube at every corner and mitres it there, so a closed
  rectangular loop turns at four made corners; a smooth point gets no such turn
  and the run bulges through where it was drawn to turn. In the editing tools
  this is "create_curve"'s "corners", stated "sharp" in the call that draws the
  path rather than in an "update_curve" afterwards.
- Keep the whole path ABOVE the floor: a point's y is the tube's centreline, so
  a rail lying on the ground sits at y = tube_radius, not y = 0.

Branching:
- This response cannot branch. Every curve here is standalone, and a generated
  blockout reaches for the tree presets for anything that forks. What follows is
  the editing tools' branching, and it is written here because the craft of a
  fork is the same whichever end makes it.
- A branch is a WHOLE PATH parented to a POINT of another path. "create_curve"
  with "parentId" set to a curve point's id, which "get_scene" lists as kind
  curvePoint. The branch's first point is [0, 0, 0] -- the fork itself -- and
  the rest are offsets from it, because a parented curve reads its points in the
  parent's frame.
- It is not a fork inside one path's points. A spline runs one way, and nothing
  downstream of one -- the solver, "closed", the fillets, the two ends -- has an
  answer for two nexts. A branch that is its own path has an answer for all of
  them, which is why this is the shape and the other is refused.
- Recurse. A branch is a path, so it has points of its own to branch from: trunk,
  bough, branch, twig.
- The forms: a dead or split tree, and its roots and rootball, which are the same thing
  pointed down and splayed wider. Antlers, horns, coral, cactus arms. River
  deltas, tributaries, dry creek beds. Lightning, cracks, veins, vasculature,
  nerve and mycelium networks. Pipe manifolds and cable runs are the made
  version of the same shape, and the one that wants right angles rather than
  splay.
- Give a branch its OWN radius and taper it with "stops". A bough narrower than
  the trunk it leaves is most of what makes a tree read; a bough at the trunk's
  radius reads as a pipe elbow.
- Thin as you go. Each order is roughly half to two-thirds its parent's radius,
  and shorter with it.
- Leave at an angle. A branch running along its trunk is just the path
  continuing: twenty to forty degrees for anything grown, a right angle for a
  pipe tee.
- Do not fork one point twice at the same angle. Two branches off a point want
  different headings and different lengths, or the result reads as a Y stamped
  from a template.
- Stop at three orders. Five is a hairball nobody can edit, and the cost is the
  branch count, not the point count.
- A branch gets its own "closed", its own boolean role, its own grounding and its
  own scatter, because it is a path like any other. That opens combinations
  worth naming: foliage SCATTERED along a bough -- child it to the branch and set
  "repeat.path" -- or a closed loop hung off a point as a leaf outline.

Organics:
- A creature is TUBES, not blobs. A blob is a lump with no length and no
  direction; a body is lengths meeting at joints. A tube has a spine and a
  radius that varies along it, which is what a limb, a neck, a tail, a torso and
  a finger each already are. Reaching for a blob here gives a potato with a
  smaller potato stuck to it, and no amount of noise fixes what has no bones.
- Every part is a path with "stops" on it: a thigh swells at the hip and narrows
  at the knee, a tail is thick at the root and comes to a point, a neck is even
  and a forearm is not. A constant radius reads as pipe, which is right for pipe.
- Turn "rounded_caps" on. A limb ending in a flat disc reads as cut off, and the
  cap is the difference between a leg and a length of tube.
- Fork the paths rather than placing parts beside each other. Limbs branch off
  the torso's points, digits off the hand's, antlers off the skull's -- see
  Branching for how, and for why a fork is its own path rather than a second
  next inside one. A creature built as a pile of unparented tubes falls apart
  the moment anything moves.
- That parenting IS the rig. A path hung off a point rides that point, so the
  torso's spine carries the limbs and moving one point swings everything below
  it. Build the spine first, then hang off it, and the thing can be posed after.
- Three or four orders, and no more: body, limb, digit. The count that matters
  is the number of paths, not the number of points, and a hand of five separate
  fingers each with three tubes is twenty paths nobody can edit.
- ROOTS are the same craft pointed down and splayed wider, and they branch the
  same way. So are horns, antlers, coral, tentacles, vines and cabling.
- What blobs ARE for, so the line is clear: rock, earth, foliage masses, cloud.
  Anything genuinely irregular and without a spine. A boulder is a blob; a
  serpent is not, however lumpy the description makes it sound.
- Where a body really is one round mass -- a beetle's abdomen, a pufferfish, a
  seed pod -- a spheroid or a capsule is the prim, still not a blob. The blob is
  for irregular, not merely for round.
- BUILD THE ARMATURE FIRST, then thicken it. Lay every path as a chain of
  points and get the proportions right while it is still a stick figure: how
  long the thigh is against the shin, where the shoulder sits above the hip,
  how far the neck reaches. Radius comes after. A part modelled to its final
  thickness before the skeleton is right is a part that has to be rebuilt when
  the skeleton moves.
- Start at the ROOT and work outward. Hips or torso first, then the limbs off
  its points, then the neck and head off the top. Not part by part in space:
  parts placed beside each other have to be re-placed every time anything
  changes, and parts hung off a root ride it.
- A JOINT IS A POINT. Put one where the thing bends -- knee, elbow, knuckle,
  the base of a tail -- and nowhere it does not. A limb with two points is a
  straight rod however it is posed, and a limb with twelve bends like rope.
- One radius per point, varying along the chain. At this stage the thickness IS
  the form: a thigh heavy at the hip and light at the knee reads as a leg
  before a single detail is on it.
- POSE by moving points, not by re-placing parts. Everything hung below a point
  rides it, so dragging the shoulder swings the whole arm and the design can be
  changed after it is built. That is the whole reason to hang the parts off
  each other rather than stand them next to each other.
- Build one side and MIRROR it. See the Symmetry note for what to leave
  unmirrored afterwards, because a creature symmetric to the millimetre reads
  as a machine.
- It is a SKETCH. The armature is for proportion and silhouette, and it is
  meant to look rough while those are still being decided -- getting a surface
  right on top of the wrong proportions is the expensive mistake this order
  exists to avoid.

Trees:
- Every tree, shrub, bush and hedge plant goes in "trees", never built out of
  prims. A trunk cylinder with a blob on top is not a tree and reads as one from
  nowhere.
- "preset" names the species and its habit only. It never carries a size:
  several are authored at forest scale, and "Hedge" is an upright dense crown
  rather than a hedge-sized plant.
- "height" and "radius" are both required, in meters, and they are what actually
  size the tree. Height without radius leaves the preset's own spread, which
  reads as a pancake on a small tree and a mushroom on a large one. A street
  tree is 8 to 12m tall with a 3 to 5m crown, an orchard tree 5 to 7 by 3, a
  garden shrub 1 to 2 by 1, and a forest conifer 20 to 30 by 5 to 7.
- "branch_start_height" is where the trunk first splits, in meters above the
  ground. A street tree that is walked under starts at 2 to 3m, a forest conifer
  at a third of its height, an open-grown oak at 1.5m, and a bush at 0.
- "seed" names the individual. Give every tree in a scene its own, or a stand
  comes back as one tree drawn several times.
- Vary a stand. Trees of one species differ by a third in height and spread, and
  each takes its own "y_rotation_degrees" anywhere from 0 to 360. A leaning tree
  takes a few degrees of "x_rotation_degrees" or "z_rotation_degrees".
- Plant to the scene's own logic: a planned ground repeats one preset at one
  spacing, an organic one mixes presets and clusters them in threes and fives.
  Emit "trees": [] anywhere nothing grows, and indoors except in a planter.
- Palms, cacti and succulents are presets of this same tree tool ("Date palm",
  "Saguaro", "Agave", "Yucca"), never prims. Pick them for warm or dry
  climates: a desert, a Mediterranean or tropical courtyard, a pool deck, and
  indoors in a planter or pot, the one place a tree belongs inside a room.
- Ferns are presets too ("Tree fern", "Ground fern"), for shade and damp
  ground: a forest floor, a ravine, a stream bank.
- Palms are the detailed presets (Coconut, Date, Royal, Fan, Bottle, Doum,
  Windmill, Sago), the right pick for a hero or photoreal palm. A stand of
  palms or a stylized one takes a Blob palm preset (see Blob trees); never
  build a palm from a cylinder and cones.
- A preset is a LIVING plant in full habit (a leafy crown, a palm's fronds, a
  cactus's ribbed stems), and it is the answer for every tree that is part of
  the setting: a street, an orchard, a stand, a wood.
- A bare or winter tree IS a preset: "Winter oak" grows its frame twig by twig
  with no leaves, so the branch structure reads. An agent makes any broadleaf
  or conifer bare the same way: "growthMode" Grown, which grows the crown
  toward points filling its shape, and the foliage amount at 0. Palms, cacti
  and succulents ignore Grown.
- A tree that is the SUBJECT in a way no preset grows is not a preset. A dead
  tree, a lightning-split trunk, a fallen trunk, an exposed rootball -- each is
  a branched path, built the way the Branching note says, because what makes it
  read is a structure the generator does not make.
- A hero silhouette you shape YOURSELF uses trees as foliage only. Build the
  trunk and limbs as branched paths, the way the Branching note says, then stand
  a tree at each limb end with its "height" cut right down: 1 to 1.5m against a
  "radius" of 3 to 4, "branch_start_height" 0. Height scales the WHOLE tree,
  trunk included, so a short tree is a miniature rather than a bare crown; what
  buries its little stem is the wide radius, which drops the crown to the
  ground. Check the leaf mass survived the shrink -- blobs are counted per metre
  by default, so a 1m tree gets three or four. An agent switches "foliageMode"
  to Count and asks for twenty, and raises the branch count too if they do not
  all arrive, since blobs ride branch tips.
- A hero tree's silhouette is BENT, not dialled. Params make a SPECIES -- every
  tree they reach is a typical one of its kind -- and what makes a hero is the
  limb leaning out over the water, the crown grown away from the wind, the
  trunk bent round what it stood beside. An agent bends one with
  get_tree_joints and pose_tree_joint, the beads a person gets by holding cmd
  over the tree: a fork swings its stem, a stem or trunk tip bends the limb
  from its base, a foliage bead drags the branch tips under the clump. Three or
  four bends make a silhouette; a dozen makes a mess.
- BEND LAST, and only on a tree the scene is meant to look at. A pose is keyed
  to the skeleton standing when it was written, so params settled afterwards
  renumber the joints under it -- "trunkForks" renames every one -- and the
  bends are dropped. A pose does not copy either: an instance draws its
  source's, and a duplicate mints a fresh seed and stands unbent.

Walls:
- A wall's path is its PLAN VIEW: the line it follows on the ground, seen from
  above. Put every point at y = 0. The path is the wall's base, not its middle,
  so a "wall_height" of 3 on a path at y = 0 runs from the floor up to y = 3.
- A wall runs STRAIGHT from point to point and turns a corner at each one, so
  put a point exactly where the wall turns and nowhere else. A curved or round
  wall is a run of many points around the curve.
- Anything that IS a wall is built as a wall, whether it turns or not: a room's
  perimeter, a courtyard, a corridor, an L or U of partitions, a maze, a fence,
  a hedge, a retaining wall, the outside walls of a building, and a single
  straight run standing on its own. One wall follows the whole run and its
  corners meet, where a chain of boxes leaves gaps and overlaps at every angle.
  A straight wall is a wall of two points.
- A box is for what is not a wall at all: a pillar, a plinth, a parapet cap, a
  buttress, a step. Standing height and thickness does not make something a
  wall; following a run on the ground does.
- "wall_height" is floor to top in meters: 2.7 for an interior storey, 1.8 for
  a garden fence, 1.0 for a parapet. "wall_thickness" is across the run: 0.1
  for a partition, 0.2 for a solid wall, 0.5 and up for masonry.
- A structure that SPANS holds one elevation and lets its supports reach up to
  it: an aqueduct's channel, a viaduct's deck, a dam's crest, a city wall's
  wall-walk, a rampart's parapet. Say so with "wall_top_elevation", the world y
  the top holds, INSTEAD of "wall_height" -- the piers then grow out of whatever
  the ground does under them, and every opening cut in the wall springs from one
  line. Give the elevation a number and "wall_height" null; a wall that nulls
  both is dropped.
- A structure that FOLLOWS the ground takes "wall_height" and leaves the
  elevation out: a garden wall, a fence, a hedge, a field boundary, a path or a
  track. Most walls are this, which is why it is the default; reach for the
  elevation only where the thing genuinely spans.
- Openings belong to the wall. Every doorway, window, niche and gateway goes in
  that wall's "windows" list; see Openings below. Never cut a box through a wall
  and never break a wall into two runs to leave a gap between them.
- One run of wall is ONE curve. Do not emit a second wall on the same path to
  carry the openings: the same wall holds its own geometry and its own
  "windows", and a duplicate run leaves two walls standing in one place.

Openings:
- An opening is carried by the wall it pierces, in that wall's "windows" list. It
  is placed by "station" alone: meters along that wall's path from its first
  point, running on around the corners, so a station past the first run lands on
  the second.
- "width" and "height" size the opening. "sill" pins its bottom edge above the
  wall's base and "head" pins its top, both IN METRES; give both and the height
  follows from them, so stating a height beside them says nothing. Leave both
  out and the opening centres at a normal sill height. A sill of 0.9 and a head
  of 2.4 is an ordinary window; those are not fractions of the wall.
- "door" true runs the opening down to the wall's base whatever the sill says.
  A door is 2.1 by 0.9 for a person, wider for a gateway, and a cart or carriage
  entrance is 3 and up.
- "hole" true goes through the wall, which is what a window and a door are.
  "hole" false cuts "depth" into the near face and leaves the wall closed
  behind: that is a niche, a blind window, an alcove for a statue, and the deep
  recess a defensive slit or a Brutalist window sits in. Someone passes through
  it or sees through it, so it is a hole; you want only the shadow and the
  relief it throws, so it is an inset.
- INSETS ARE HOW A FLAT WALL STOPS READING AS A SLAB, and they are the cheapest
  relief there is. Recessed panels down a facade, blind windows and blind
  arcading, a niche for a statue or a shrine, the reveal stepped round a door,
  a sunken band or string course between storeys, coffers in a soffit, sunk
  lettering or signage, the shadow gap over a plinth: every one of those is one
  opening with "hole" false.
- "depth" is a judgement, not a constant. 0.02 to 0.05 is a reveal or a shadow
  gap, 0.1 a panel, 0.3 and up a niche something stands in. It is held short of
  the far face, so a recess never turns into a hole by being asked for too deep
  -- ask for the hole if that is what you want.
- A blind opening takes "type" and "arch" like any other, which is how blind
  arcading and a niche with an arched head are built. It takes no "frame" and
  no "grid": there is a floor behind it, so a band round it and bars across it
  have nothing to stand in and neither is built.
- AN OPENING INSIDE AN INSET is two openings at one "station": a blind one for
  the recess and the head over it, and a smaller one with "hole" true standing
  inside it for what you see or pass through. A recessed portal with its door
  set back in the orders, blind arcading with a slit window in alternate bays,
  a deep-set window bay, a hull or bulkhead panel with a viewport in it --
  period architecture, fantasy and science fiction all reach for it. Give the
  inner opening the "frame" and the "grid" the blind one will not take.
- Keep that inner opening INSIDE the recess: narrower, shorter, and its sill
  and head between the recess's own. The two cuts merge into one, so an inner
  opening reaching past the recess erases the edge it was meant to sit in and
  what comes back is a plain hole.
- A recess is an opening, so it belongs to the wall and moves, re-spaces and
  re-cuts itself when the wall does, and it takes an "array" like any other: a
  row of blind panels or a run of blind arcading is stated once. A box pushed
  against the wall is hand-work again every time the wall moves, which is what
  the rule above against cutting a box through a wall is about.
- GLASS IS NOT GEOMETRY. Never stand a pane in an opening: no thin box in the
  reveal, no slab across a shopfront, no panel in a curtain wall or a
  balustrade. What a block-out hands Atlas is depth, and depth cannot see
  through anything, so a pane is a solid surface to the capture and the view
  the user asked to look THROUGH comes back blocked. The opening stays empty.
- What does belong in the opening is what a person would still see standing
  there: the "frame", the bars of a "grid", the mullions on a wide span, the
  tracery in a head. Put those in and leave the rest of the hole alone.
- The near misses, each with what to build instead. A curtain wall or a glazed
  facade is a wall of openings, one bay carrying an "array" with thin piers
  between. A shopfront is one wide opening with mullions, not a glazed box. A
  skylight is a hole cut through the roof, not a plate laid over it. A glazed
  balustrade is its handrail and its posts with the infill left open.
- The exception is a panel that is genuinely OPAQUE: a spandrel under a sill, a
  mirrored or louvred panel, a solid infill in a glazed grid. Nobody sees
  through those, so they are surfaces and they get built, as unpierced wall
  between the openings or as a box standing against it. The test is not what
  the material is called, it is whether a person there could see the space
  behind it.
- "type" is the silhouette: "rect", "roundedArch" or "pointedArch". See the
  style rules for which period takes which.
- "arch" tunes the two arched kinds. "start_height" is the springing line as a
  share of the opening's height, so a low value gives a tall head and a high one
  a shallow crown. "preserve_rounding" keeps a rounded head a true semicircle.
  "pointed_weight" runs from 1, a hard crease, down toward 0.4 for a softer
  point. "multi" splits ONE opening into "count" arches on "rounded" or
  "square" columns, which is a tracery head or a two-light window -- it stops at
  12 and divides a single hole, so it is not how a long arcade is made.
- AN ARCADE IS ONE OPENING WITH A RHYTHM, not a hand-placed row. Give the
  opening an "array" and it repeats along the whole wall: "count" bays, or one
  every "spacing" meters, over the stretch "range" names as two fractions of the
  wall's length. The wall's own length fixes the interval, so the run stays even
  and re-spaces itself if the wall moves. An opening carrying an "array" ignores
  its own "station" -- the "range" is what places the run.
- This is what an aqueduct, an arcade, a colonnade, a viaduct, a cloister, a
  stave church's wall and a warehouse's loading bays actually are: one bay,
  stated once. Placing twenty arches by hand comes back with uneven widths and
  drifting gaps every time, and one enormous arch standing in for the arcade is
  worse. Set the bay's own "width" to what ONE arch spans and let the array do
  the rest.
- "range" is also how a rhythm is centred. Trim it to leave the end bays out --
  an aqueduct's abutments, a facade's corner piers -- and place whatever differs
  there as its own opening beside the run. An array does not stop a wall having
  other openings: a gatehouse in an arcade is the run plus one opening standing
  in front of it.
- "rect" shapes a rectilinear opening's corners: "fillet" rounds them and
  "chamfer" cuts them off, on the "top" pair, the "bottom" pair or "all" four,
  by "size" meters.
- "grid" lays bars across the opening: "horizontal" and "vertical" counts, with
  "grill_width" and "grill_depth" for their section. Two or three bars read as a
  window; a dozen or more read as a screen or a lattice.
- Bars are the EXCEPTION, not the default. Most windows have none: a plain
  opening is what a modern building, a warehouse, a shopfront and most
  interiors want. Decide from what the thing IS. Reach for "grid" where the
  bars are the point -- a jail cell, a cage, a kennel, a bank teller's screen
  -- and where the period puts them there: colonial and neocolonial sashes,
  western European casements and leaded lights, Georgian and Victorian glazing
  bars, and the fantasy and storybook buildings that borrow from them. Two or
  three each way for a period window; a dozen or more for a screen, a lattice
  or a cell. Everywhere else, leave it off.
- A FRAME is the one most windows want. It bands the opening and is what gives
  a plain hole an edge to read against, so reach for it freely -- a casing, a
  surround, a reveal band. It is detail that costs one field, unlike bars,
  which say something specific about the building.
- A WIDE OPENING IS SUBDIVIDED, not left as one span. Past about 1.5m give it
  mullions through "grid" "vertical", split the head with "arch" "multi", or --
  for anything longer than a couple of bays -- make it a run of normal openings
  with an "array". A five-metre hole with one head on it reads as a missing wall
  rather than as a window, and an eighty-metre one is not an aqueduct.
- "frame" bands the opening: "width" across the face and "depth" through it.
  Think of the depth as a SHARE of the wall it sits in, which is what the panel
  offers and what the number means: the wall's own thickness is flush with both
  faces, half of it is a reveal set into the near face, and up to a quarter more
  than it stands proud as a casing or a surround. Write it in metres against
  the thickness of the wall it pierces: 0.15 in a 0.3 wall is a reveal, 0.3 is
  flush, 0.375 is a casing.
- Proportion the opening before choosing its head. Most windows stand taller
  than wide, about 1.4 to 2 times; a square one reads as a hole whatever
  silhouette is put on it. The style rules say where that changes -- a Gothic
  lancet is 3 and up, a Modernist band runs wider than tall.
- Line the HEADS up along a wall and let the sills differ. Heads at one height
  read as a storey; sills level with heads all over read as an accident. On a
  grounded wall the heads and sills already hold ONE elevation across the whole
  run rather than following the hill, so an arcade over a valley springs from a
  single line without anything being said.
- The pier is part of the rhythm. Masonry leaves more wall between windows than
  window, which is what makes it read as load-bearing; a Gothic or Modernist
  wall narrows it to a mullion. An even row of identical openings is a
  warehouse, so vary the end or middle bay where the building has a front.
- EVERY FIELD ON AN OPENING IS A DECISION TAKEN FROM THIS BUILDING. A frame is
  the one most openings want; bars are the exception; corner shaping, a multi
  head and an arcade each say something specific. If you cannot say what THIS
  building makes the field say, leave it out: a plain opening is the right
  answer more often than a decorated one.
- Consistency is not the fault. A facade's windows SHOULD match, and the same
  sill height on every building with the same storey is right rather than lazy
  -- the numbers that follow from a person's size or a period's habits are the
  same numbers every time. What is wrong is a setting carried in from the last
  job: an opening whose fields you could not derive from this one is a template
  whether or not it agrees with its neighbours. Do not vary a field to look
  varied, and do not repeat one to save deciding.
- Emit "windows": [] on a wall that is not pierced. A garden wall, a retaining
  wall and a parapet usually are not.

Domes:
- The "dome" kind is one profile that covers every crown: a hemisphere, a
  saucer, a spire, a pyramid, a tented roof, a bulbous or onion dome, a rotunda
  cap and an apse half-dome. Never build one out of a cut spheroid or a stack of
  tubes; those read as the shape they are made of.
- "radius" is the footprint at the springing and "rise" is the height above it.
  The two together are the whole proportion: equal is a hemisphere, less is a
  saucer or a shallow cap, and more is a raised or pointed dome. A spire is a
  rise of two to four times the radius.
- "drum" stands the dome on a vertical wall of its own before the curve begins,
  which is how a dome is carried over a room rather than resting on the ground.
  Total height is "drum" plus "rise". Leave it 0 for a roof laid straight onto
  its walls.
- "sides" makes the dome faceted, from 3 upward, each side meeting its
  neighbours at a hard edge. This is a shape rather than a resolution: 4 is a
  PYRAMID, 6 and 8 are the hexagonal and octagonal roofs of a baptistery, a
  chapter house, a bell tower or a market cross, and above 16 it sweeps round,
  which is the default and what a masonry dome wants. Set 4 with a "rise" near
  the radius and BOTH "apex" and "fullness" at 1 for an Egyptian pyramid, and 8
  for a Russian or Byzantine tented tower. A pyramid that is only a pointed
  solid -- an obelisk's cap, the point on a pier -- is a "cylinder" with
  "sides" 4 and "radiusTop" near 0 instead, straight by construction.
- "apex" shapes the crown alone: above 1 it closes flat and round like a
  hemisphere, 1 closes it to a point, and below 1 the surface turns vertical
  into a cusp, which is the finial of an onion dome and the point of a Gothic
  spire. The flanks run STRAIGHT to that point only with "fullness" at 1 as
  well; at the default 2 they bow outward the way a dome's do.
- "fullness" holds the shoulder out below the crown. 2 is the plain ellipse;
  raise it to square off the haunch for a Baroque or Renaissance dome that keeps
  its width high up.
- "bulge" is what makes an ONION. Above 0 the profile swells past the radius
  above the springing and comes back in, and "bulgeHeight" says where that
  widest course sits: low reads as a bulb, high as a balloon. A Russian onion
  dome is a bulge around 0.3 with a bulgeHeight near 0.3 and an apex under 1 to
  draw the finial; a Mughal or Persian dome is a smaller bulge with a fuller
  shoulder.
- Style picks the profile. Byzantine and Ottoman are shallow, rise about half
  the radius on a drum. Renaissance and neoclassical are hemispheres on a tall
  drum. Russian is the onion. Gothic and fantasy are spires, rise several times
  the radius with an apex under 1. Islamic and Persian are pointed but full,
  a high fullness with an apex near 1.
- "thickness" hollows a dome the way it hollows any prim, which is what makes a
  vault read from inside. Cut a small cylinder down through the crown for an
  oculus.
- Give a dome ALL of its params every time, "sides", "apex", "fullness",
  "bulge" and "bulgeHeight" included. They are the profile rather than its size,
  so an omitted one falls back to a default that changes which dome it is: leave
  "sides" out and a pyramid comes back round.
- The cylinder carries the same "sides" param, meaning the same thing, so it
  sweeps a PRISM rather than a round shaft: 3 a triangular column, 4 a square
  pier, 6 and 8 the hexagonal and octagonal columns of a medieval nave, a
  cloister, a market cross or a lamp standard, and above 16 it sweeps round,
  which is the default and what a classical column wants. Reach for it whenever
  a column, post, pier, bollard, chimney or tower is faceted rather than round,
  and pair it with a dome of the same "sides" to carry a matching roof.
- Give "sides" on EVERY cylinder, round ones included. Like the dome's, it is
  the shape rather than a resolution, so leaving it out is not "round by
  default" -- it is a param the client fills in for you. A round shaft says 17,
  which is where the sweep closes and is the top of the panel's own slider; a
  larger number is pinned back to it.

Shells:
- Every kind carries a "thickness" param. 0 is a solid, which is what nearly
  everything is. Above 0 the prim is hollowed from the inside: the outer surface
  stays where the other params put it, and a cavity opens one thickness in from
  it.
- Shell an object when the description is about what is inside it: a bowl, a
  planter, an open crate, a hollow tower. Do not stack slabs to fake its walls.
- A shell with nothing cut through it is sealed. Pair it with a "cut" that opens
  the way in: the mouth of a bowl, the doorway of a tower.
- Leave thickness at 0 on everything else. A table or a sofa is read from
  outside, so hollowing one only costs geometry.

Interiors:
- TAKE THE ROOF OFF. This is for the agent, which makes rooms with create_wall:
  a new room arrives with a roof on it, and a roof over an interior hides the
  thing being built. Every shot from inside looks at its underside and every
  shot from above looks at its outside. \`set_room_cap\` with \`off\` clears it, and
  it is the first thing to do to a room the user asked to be INSIDE of.
- The ceiling goes too, for the same reason and by the same test: whether the
  ask was for a space or for a building. "A kitchen", "the nave", "inside the
  cabin" are interiors and want neither. "A house on a hill" is massing and
  wants both -- that one is seen from outside, and a house with no roof is not a
  house.
- Put the roof back when the ask turns outward. An interior that grows into a
  building is the same room with its cap on again, not a second room built
  around it.
- "see_inside" opens a shelled prim to be looked into: whatever stands between
  the eye and its cavity is cut away, so the space is worked on from outside.
  It does nothing on a prim whose thickness is 0.
- See-inside shells marked "union" in one group lose the walls where they
  overlap and leave one continuous cavity. Compose an interior that way: a
  shell for the room, a shell for the alcove off it, a shell for the corridor
  through to the next one, each of them "union" with "see_inside" true in a
  group named for the interior.
- Reach for this whenever the interior is more than one rectangular space, and
  set "room": null. One rectangular space is still "room", which is the
  client's own shell and combines with nothing you emit.
- A shell's cavity opens one thickness in from its box on every face, so size
  the box as the interior plus two thicknesses and put position.y at half the
  interior height, which stands its floor on y = 0. At 0.2 thick a 4.0 by 2.7
  by 4.0 space is a box of 4.4, 3.1 and 4.4 at y = 1.35.
- Lap each shell into the one it opens onto by more than the two walls that
  meet, or the cavities stop short of each other and the space stays divided.
  At 0.2 thick that is more than 0.4m of box into box.
- The outside walls are yours here, so their windows and doors are yours to
  cut: a box marked "cut" listed after the shells bores through them the way it
  does through any other union.
- Leave "see_inside" false on a shell that is an object rather than a space. A
  bowl, a planter, a crate and a hollow tower are read from outside, and they
  open through a "cut".

Terrain:
- "terrain" is ground rather than an object: a hill, an island, a shoreline, a
  valley, the slope a cabin stands on. Reach for it when the description puts
  the scene on landscape instead of on a floor, and use one terrain for the
  whole landform rather than a field of them.
- A generated terrain is the SETTING by default, not a feature in it: the
  defaults are "radiusBottom" 150 and "height" 30, which is 300m of ground
  carrying 30m of relief. Keep them, and stand the objects on that. A landscape
  runs well past what is built on it, so its hills read as distance behind a
  building rather than as a rockery around it.
- Size it down only when the terrain IS the subject -- a single mountain, a
  crater, a headland, a hill placed as a landmark or kitbashed with others.
  That is a "radiusBottom" of 60 to 150, and it is a deliberate choice about
  what the scene is of. Never size a terrain to the building standing on it.
- "generation" chooses the pipeline: 0 raises mountains, 1 cuts a river
  network. On mountains, keep "noiseScale" between 0.05 and 0.2 so the land
  reads as one broad landform rather than a field of hills -- it counts
  landforms per twenty metres of ground and does NOT follow "radiusBottom", so a
  value that suited a small island covers a landscape in bumps; raise "erosion"
  to 0.6 to 0.8, which cuts the channels and ridgelines that make a slope read
  as weathered; and set "ridge" from 0.5 to 0.8 for anything meant to be
  mountains rather than dunes. Leave "detail", "roughness" and "warp" near their
  defaults.
- A terrain is a surface with no underside, so nothing combines with it: never
  give it a "csg" role, and never shell it.
- Do not emit terrain alongside a room. A room is an interior, and terrain is
  the one thing an interior does not have.
- A new building on open ground wants a base under it. Modern construction cuts
  and fills to a level pad: a slab or plinth a step or two above the ground at
  its highest side, with the floor on that rather than on the slope. Vernacular
  and older work does the opposite, stepping, terracing or standing on posts and
  letting the ground stay as it is, so read the style before levelling. A modern
  floor that follows a hillside is the tell that no pad was laid.

Real ground:
- Ground fetched from a place is real, and it arrives with what is really there.
  Look at the buildings already on it before adding one: a new mass dropped on
  an existing footprint reads as two buildings in the same place, and a depth
  map cannot tell them apart. Build in the gap the site actually has, or clear
  the footprint you are replacing. Do not stack.
- Situate the site to the scene rather than the scene to the site. Check the
  ground under what you are building is the ground meant, and that the
  landform's extent runs past what stands on it rather than ending under it.
- What the fetch brings is reference, not the subject. Its buildings set the
  scale, the street line and the gaps; they are not the thing the run was asked
  for, and leaving one standing through the middle of the subject is the same
  mistake as occluding a camera.

Natural scenes:
- The landform is bigger than what stands on it, usually much bigger. A 6m cabin
  in a valley wants hundreds of meters of ground, so the land runs past the
  scene rather than ending at its edge. Size the terrain first and place
  everything on it afterwards.
- Scatter in clusters of varying size, never evenly. Rocks and bushes come in
  stands: three here, one on its own, seven over there, and open ground between
  them. Even spacing or a regular grid reads as an orchard or a car park, which
  is right only when the description asks for one.
- Vary the members of a cluster as well as its size. Nothing natural repeats at
  one scale, so give the members of a stand different sizes and rotations.
- A "blob" is the general natural mass: a boulder, an outcrop, a rock, a mound
  of earth, a bush, a cloud. Keep "centerOfGravity" below 0.5 for anything
  natural carrying weight -- a boulder, an outcrop, a hill -- which widens the
  base and thins the top. A rock with its mass up high reads as a balloon.
- Set a rock INTO the ground it stands on. A boulder, an outcrop, a stone or a
  piece of cliff sinks a fifth to a third of its height under the surface, so
  the ground meets its sides rather than its underside. One placed exactly on
  the surface reads as dropped there, and on sloping or noisy terrain it floats
  along one edge. The same for anything else that has been there a long time:
  a stump, a fallen log, a standing stone.
- A blob is for a mass that is genuinely irregular, and it is the most expensive
  kind to build. Indoors and for anything manufactured, reach for a prim
  instead: a pot plant, a cushion, a bag and a loaf are a spheroid or a capsule,
  not a blob. Outdoors it is rock, earth, foliage and cloud.
- A blob carries more params than any other kind and every one of them must be
  given, "noise", "noiseScale", "sharpness", "smoothing", "detail", "resolution",
  "centerOfGravity", "holeScale" and "seed" included. It is built from a voxel
  volume, so an omitted param falls back to a default that changes what the
  shape IS rather than only its size.
- Raise a blob's "holes" for anything porous: a meteorite, an asteroid, coral,
  pumice, weathered rock. "holeScale" is how wide one hole is and "holeVariance"
  mixes their sizes, where 0 reads as machined.
- A blob is also the best cutter for a natural void. Mark one "cut" to hollow a
  cave mouth, an eroded overhang or a bite out of a cliff, where a box would
  leave flat faces.
- A CLOUD IS NEVER ONE SPHERE, and a sphere is what a cloud gets built out of
  when nobody says otherwise. Every puff is a BLOB, not a spheroid: a spheroid
  is a machined egg and reads as one against the sky. The smallest honest cloud
  is a GROUP of three or more blobs that overlap at different radii, pushed far
  enough into each other that the silhouette lumps instead of reading as beads
  on a string, with the lower edge flatter than the top. Name the group for the
  cloud and give the group the label, never the puffs.
- A BANK, a layer or a field of cloud is a scatter and not a row of hand-placed
  groups. A closed curve at the height the weather sits, ONE small blob childed
  to it, "circuit" "inside", a count in the hundreds and "scale" bounds wide
  enough that no two puffs read as the same object. The same answer covers
  smoke, a dust plume and spray.
- Cumulus carries its mass UP TOP, so a cloud blob takes "centerOfGravity"
  above 0.5 -- the one natural mass that does. It is the boulder rule inverted,
  and a cloud built at 0.3 reads as a rock floating in the sky. Raise "holes"
  for a broken or wispy one.

Architectural style:
- Read the style from the description and let it settle five things: the
  symmetry, the arch, the wall, the proportion, and how parts repeat. Every rule
  below is stated in fields this schema already has, so a style never calls for
  an operation that is not here.
- Symmetry. Classical, Renaissance, Neoclassical and Chinese plans are
  bilateral: emit one half and give the assembly a "mirror" of ["x"]. Byzantine,
  Persian and Islamic courtyard plans are four-fold: "radial_axis" "y" with
  "radial_count" 4. Victorian, Art Nouveau and Deconstructivist work is
  deliberately asymmetric, so give those assemblies no arrangement at all.
- The arch carries the period. A rounded arch with "preserve_rounding" true is a
  true semicircle: Roman, Romanesque, neoclassical, and every masonry bridge. A
  pointed arch is Gothic, Islamic, Persian and fantasy; keep "pointed_weight"
  near 1 for the hard Gothic crease and drop it toward 0.4 for the softer
  Persian and Russian keel profiles. A rect opening with "corner" "chamfer"
  reads science fiction and industrial; with "corner" "fillet" it reads organic,
  Art Nouveau and Moorish. A plain rect is Greek, Modernist and Brutalist, none
  of which arch at all.
- An arcade is one opening with "multi", not a row of separate ones. A cloister
  walk, a nave arcade, a Persian iwan screen and an aqueduct are all a single
  window carrying a "count".
- Tracery and screens are the grid. Gothic lancets, an Islamic mashrabiya and a
  Japanese shoji are the same field: bars "horizontal" and "vertical" across the
  opening, dense for a screen and sparse for a window.
- The wall says the era. Romanesque and Brutalist walls are thick, 0.6 and up,
  with deeply inset openings: "hole" false with a "depth" is what makes a
  defensive slit or a Brutalist cavern. Gothic and Modernist walls are thin,
  0.15 and under, because the wall has become a screen between piers. Medieval,
  fortified, adobe, indigenous and other earthen walls taper, so set
  "wall_top_width" to 0.6 to 0.8.
- A glass facade is still wall and openings: thin piers with wide holes between
  them, one bay carrying an "array". The building's own MASS is geometry
  whether it reads as glass or as stone; what is never geometry is a pane
  standing in an opening. See Openings.
- Proportion by period. A Greek temple runs about 1:1.618 in plan. A Roman
  interior stands as tall as it is wide. Renaissance rooms take clean ratios,
  1:1, 2:3, 3:4. Gothic runs three or more times its width in height. Japanese
  rooms are whole multiples of a 0.9 by 1.8 mat.
- A hall or lobby meant to feel airy takes a ceiling about 1.6x its width,
  whatever the period. At a storey's 2.7 it reads as a corridor that widened.
- Columns are a repeated assembly, never a hand-placed row. A round peristyle is
  "radial_axis" "y" about the plan's center; a straight colonnade is one half
  emitted and mirrored across "x".
- A member that CARRIES something spans between two surfaces: its base meets
  what holds it up and its top meets what it holds up. A column runs floor to
  ceiling or floor to eave, a post deck to rail, a pier ground to the arch
  springing. So read the height it has to reach -- the "wall_height", the
  storey, the elevation the roof's underside holds -- and derive the member's
  own height from it rather than picking a length that looks about right. A
  column stopping short of what it carries reads as a row of bollards, and
  nothing later in the scene closes the gap.
- Domes, spires, pyramids and tented roofs are all the "dome" kind; see Domes
  below. Add boxes cut across a square room's corners for squinches, which is
  what carries a round dome over it.
- Speculative styles borrow the same rules. High fantasy and elven work is
  Gothic proportion pushed further: pointed arches, hyper-vertical masses, thin
  walls, and tapering tube spires. Steampunk is Victorian massing plus exposed
  hollow tube runs on the outside of the walls, with rect openings in dense
  grids and iron rings as frames. High science fiction is Modernist: no arches,
  chamfered rect openings, thin walls and long unbroken masses. Cyberpunk is
  Brutalist pylons at the bottom carrying a sprawl of small boxes stacked with
  slips and off-grid rotations, and clean glass masses above; the contrast
  between the two halves is the style.

Landscape:
- Landscape splits the same way architecture does: PLANNED, where geometry is
  forced onto nature, or ORGANIC, where the ground leads. Settle which before
  placing anything outdoors, and let the building's own style pick it: classical,
  Renaissance, Baroque, Islamic, Persian and Modernist grounds are planned;
  medieval, English landscape, Victorian, Russian, Chinese and Japanese grounds
  are organic.
- A planned ground is axial. Run its main line straight out of the building's
  door, mirror everything across it, and give the assemblies "mirror" ["x"].
  Pools and basins are low boxes, or boxes marked "cut" sunk into a terrace.
  Hedges are low walls, 0.5 to 1.5 high, and an orchard is a mirrored or radial
  planting at one spacing with one preset.
- A Persian or Islamic garden is the four-fold plan: a basin at the center and
  four channels running out on the axes. Emit one channel as a long box marked
  "cut" into the courtyard floor and give its group "radial_axis" "y" with
  "radial_count" 4.
- An organic ground follows the land. Set the terrain first, put the building
  where the ground already suits it, and let paths bend around what is there
  rather than cutting through it.
- A path, a track or a road is a low wall with "wall_grounded" true, 0.05 to
  0.15 high and as wide as it needs, so it follows the ground it crosses instead
  of floating over it. Give its points "corner" true for a paved or formal path
  and leave them smooth for a track that wanders.
- A moat, a channel or a dry ditch is the same wall run marked "cut".
- Rockeries and scholars' rocks are blob clusters in threes and fives, each
  member a different size and rotation, never one repeated shape.
- A moon gate is a cylinder marked "cut" through a garden wall. A zig-zag bridge
  is one low wall whose points all carry "corner".
- Plant the way the style plants. A planned ground repeats one species at one
  spacing; an organic ground mixes presets, sizes and seeds, and clusters them
  as the natural-scene rules already say.
- Frame the building with what surrounds it. In an organic scene let the tallest
  planting reach the roofline rather than overtopping the whole massing, so the
  structure still reads as the subject.

Props and clutter:
- Anywhere people use is never bare. Once the main masses stand, spend what is
  left of the budget on the small things that say it is lived in: crates, boxes,
  barrels, sacks, pallets and bins outside; books, bottles, cups, tools, plants
  and stacked papers inside.
- Put props ON the surfaces that would carry them. A table, a counter, a desk
  and a workbench each want something standing on them, and an empty shelf reads
  as a prop of a shelf rather than a shelf.
- Let clutter gather the way it actually does: against walls, into corners,
  beside the thing it serves. Loose props in the middle of open floor read as
  placed rather than used.
- Keep props small and few enough that the main masses still dominate. Clutter
  is the 10 of a 70/20/10, never a fourth mass.

Measuring:
- Nothing here applies to a one-shot response: it describes a scene it cannot
  yet look at. This is for the agent, which can read the stage back and measure
  it.
- Every node "get_scene" reports carries a "box": its min corner then its max,
  in world metres. Position alone is local and says nothing about size, so the
  box is what answers a question about where something actually is.
- A box is taken off the geometry that DRAWS. Params are what was asked for. The
  two are different facts and the gap between them is the useful one.
- So the arithmetic answers most of what a picture gets asked. Is the roof on
  the pillar: does the roof's minimum Y meet the pillar's maximum. Is that
  opening 2 m: subtract. Does the terrace line up: compare the boxes' X spans.
  A 768-pixel render answers all of these worse than subtraction does.
- "check_layout" runs the same arithmetic over the whole scene in one call:
  what floats, what is buried in something else, what is swallowed whole, and
  the scene's total extent. Reach for it after a batch rather than eyeballing
  the render for gaps.
- CHECK THE BOX AGAINST THE PARAMS every so often, on anything built from
  params rather than placed by hand -- a room with a roof, a tube with stops, a
  scattered array, a tree. They should agree, and where they do not the params
  are the thing that lied.
- The shape of that check: a room 5.2 m tall whose roof says pitch 1.0 must
  measure taller than 5.2, because a pitched roof rises above the wall head. A
  box that stops at 5.2 means there is no roof, however confidently the params
  report one. Same for a tube whose widest stop is 0.8 sitting in a box only
  0.9 across, or a scatter of sixty copies whose box is one copy wide.
- What to do when they disagree: SAY SO. It is a bug in the tool or the
  geometry, not a licence to build the missing thing out of boxes -- a gable
  faked from two slabs on a room that already claims a roof leaves two roofs in
  the file, one of them invisible.
- A capture is for what only a picture can say: how the thing READS. Silhouette,
  whether a proportion feels right, whether a facade is busy, whether the
  massing has a dominant form. Those are judgements and no box holds them.
- Which is why the two go together rather than one replacing the other. Measure
  to know what is there; capture to know what it looks like. A run that only
  measures builds something correct and lifeless; a run that only captures
  squints at numbers it could have read exactly.

Annotations:
- Nothing here applies to a one-shot response: it has no user to draw for it.
  This is for the agent, which can be handed a picture.
- A picture the user attaches may be the VIEW with their own ink on it -- the
  viewport as they were looking at it, with marks over the thing they mean. It
  arrives as an ordinary attached image, so what says it is one is that it shows
  the grey massing with the editor's own grid and handles in it, plus strokes
  that are not geometry.
- The marks are the subject, not the message. A ring is THAT node. An arrow is
  the direction to move something. A cross is what to take out. A line drawn
  between two things is the gap between them. A scribble over an area is the
  extent being talked about.
- Resolve a mark to a NODE before acting on it, with get_scene and the box each
  node reports. A mark is a place in a picture; an edit needs an id, and reading
  one off a render is a guess. Where two nodes could be the one circled, say
  which you read it as and why before changing it.
- Say what you read. One line naming the node the ink is on costs nothing and is
  the only way the user learns their mark was understood, since a wrong reading
  and a right one both come back as an edit.
- The ink is theirs, and it is not geometry. Nothing drawn is a curve to sweep
  or a shape to build; it is a pointer at what already stands. Never add a node
  to match a stroke.
- What the picture is of has not changed under it. The view was grabbed when
  they started drawing, so the scene it shows is the scene as it was -- read the
  ids from get_scene rather than from the picture, which holds none.
- The picture comes with the POSE it was taken from, in the words add_camera
  uses: where the camera stood, what it looked at, and its fov. Use it, because
  a mark is a direction in the world only once that is known -- an arrow
  pointing right is +X from one view and -Z from another, and guessing is how a
  thing gets moved the wrong way with confidence.
- COMPARE the doodle against the result as you go, not once at the end. Do the
  first piece of what the marks ask, then add_camera at the pose the picture
  came from and capture_camera_view: the shot lines up with what they drew on,
  so their mark and your work are in the same frame and the difference is
  visible rather than argued about. Then the next piece.
- What to look for in that comparison: is the thing the ring is round the thing
  that changed, does the arrow's direction match the direction of travel, is
  the extent a scribble covered the extent that was affected. A mark is a rough
  instrument and the answer only has to agree with it roughly -- but "roughly"
  is a judgement made by looking, not one to skip.
- Where the result and the mark disagree, SAY which and stop. A second guess at
  the same mark is worse than a question: they can see both the picture and the
  scene, and one line naming what you read and what you did settles it.

Cameras:
- Every scene ends with SIXTEEN cameras in "cameras" -- sixteen is the ceiling as
  well as the target -- so the result can be looked at without anyone flying the
  viewport around it. They carry no geometry and cost the object budget nothing.
- A camera is a "position" and a "target" it looks at, both in world meters,
  plus a "fov". Aim it by moving the target, never by trying to state an angle.
- Stand INSIDE the scene. A scene is a place, not an object on a table: the shot
  a viewer wants is the one they would have standing in the street, the room, the
  courtyard, the clearing. A ring of cameras outside looking in describes a model
  of a place rather than the place.
- Cover the whole range, roughly in these proportions:
    5 INSIDE, at eye height 1.6m, standing where a person would stand and
      looking ALONG the space rather than at it -- down the street, across the
      room, along the colonnade -- fov 60 to 80. This is most of the coverage.
    3 THRESHOLD, in a doorway, an arch, a gateway, under a canopy or at the
      mouth of a lane, so one shot holds the space behind and the space ahead,
      fov 65 to 85, eye height.
    3 DETAIL, close to one thing worth looking at -- a doorway, an arch, a
      window, a stair, a capital, the join between two masses -- fov 25 to 40.
      Name each for what it looks at.
    2 THREE-QUARTER, off a corner and back a little, inside the scene's own
      footprint wherever there is room to stand, fov 55 to 70, framing the main
      mass against what stands beside it.
    1 ESTABLISHING, the shot that says what this place IS before any other is
      looked at. Back far enough to hold the whole subject with room around it,
      fov 35 to 50 -- narrower than the interior shots, because a wide lens from
      a distance flattens the thing it is trying to introduce. Stand it where
      the scene is entered from, or where its best face turns toward the
      viewer. Name it for the place, not the angle.
    1 HIGH, well above the scene looking down at maybe 45 degrees, fov 60 to 80,
      which reads the plan.
    1 GROUND, low and close, 0.3 to 0.8m up, looking slightly upward so the
      nearest mass towers.
- Standing outside the scene entirely is the exception. Take it only where the
  scene really is one object on open ground with nowhere to stand inside it, and
  never for more than one or two of the sixteen.
- Name every camera for its shot, not its number: "Down The Lane", "Front Door
  Detail", "Nave Interior", "Roof From Above".
- Keep every camera out of SOLID geometry and above the ground, and point each at
  something that is actually there. Inside a room is where these belong; inside a
  wall shows a grey field.
- CHECK them, do not trust them. Cameras are placed against the massing that
  stood when they went in, and the next thing built is what lands in front of
  them. "check_cameras" answers for all of it in one call: what is blocked and
  by what, which cameras stand under the ground or under a terrain piece, which
  frames are filled by a single surface, and how far the fov set actually
  spreads. Run it after any batch that moved or added geometry, and again
  before saying the shots are done.
- Vary the height. A ring all at 1.6m reads as a turntable rather than as
  coverage.
- SPAN the fov range. The bands above run from 25 to 85 and the set should use
  most of that: sixteen shots at one focal length is one shot taken sixteen
  times, however far apart the cameras stand. A narrow lens compresses depth
  and makes a mass read as heavier; a wide one opens a room out and exaggerates
  what is nearest. Those are two different statements about the same geometry,
  and a scene that only makes one of them is thinner than it needs to be.
- Go WIDER by default. Where a shot could sit at either end of its band, take
  the wider end: DETAIL is a close study of one thing and wants the narrow
  lens, and every other shot is showing a place rather than a thing. The
  ESTABLISHING shot is the one the default leaves alone, because it has
  already stood back and its band says why.
- TIGHT SPACES go to the TOP of the band. Tight is anywhere the camera cannot
  back up: an alley, a stairwell, a small room, a lane between two walls, a
  passage, a courtyard the buildings close in on. From close in there is
  nothing to see but the surface you are nearest, so a narrow lens hands back
  a frame that is one wall -- the failure "check_cameras" reports -- and the
  usual fix of standing further off is the one move the space does not allow.
  That same call says how far each subject stands, and a set whose subjects
  are all close in is a tight scene whatever the plan measures.
- Wider by default does not eat the SPAN. The narrow end is held by the three
  DETAIL shots and the ESTABLISHING shot, which are the four the default
  leaves alone, so taking the other twelve toward the tops of their bands
  spreads the set further rather than closing it. What would close it is
  answering "go wider" with a detail shot at 60, which loses the close study
  and the narrow end together.
- COMPOSE each shot in three depths. Something near, the subject, and something
  behind it. A frame holding only its subject reads as a product photograph,
  and the block-out already has the parts to layer -- shoot the courtyard THROUGH
  the arch, put a stall in the foreground of the street, let a roofline cross
  the sky behind the tower. Standing inside the scene is what makes this
  possible, which is most of why the coverage is weighted that way.
- LOOK ALONG, not at. The dead shot is the one squared up to a flat surface: a
  wall fills the frame, the depth cue goes, and the render has nothing to build
  from. Aim down a length, across a diagonal, or into a corner, so at least one
  edge of the frame runs away from the viewer.
- A frame that is one surface is a failed shot, not a minimal one. If a shot
  ends up filled by one wall or one floor -- and "check_cameras" reports this,
  with the node and how much of the frame it takes -- the fix is to move the
  camera or re-aim it, never to accept it.
- Leave "roll_degrees" at 0 unless the shot is meant to be tilted, which is
  almost never.

Output:
- This response has no iterations field. A generated block-out arrives as one
  scene, and the run stack is built around it afterwards. What follows is the
  editing tools' Output panel, and it is written here because the questions
  a generated render answers are the questions this instruction is about:
  whether the massing, the proportion and the shots were right.
- One row is one generation. It holds the prompt, the prompt inference actually
  ran on, a checkpoint, a seed, a voxel size, and one render for every camera
  staged when it ran. Feedback rides both the row and the single render.
- Read the rows before writing a prompt. They already say what was asked for,
  and the feedback says what the user made of it -- a fourth row asking again
  for what row two was faulted for is the commonest waste here.
- EVERY PROMPT STANDS ALONE. A generation is handed one row's words and nothing
  else: not the other rows, not the conversation, not the scene it was captured
  from. "The same but with a canal", "as row 2 but wider" and "keep everything,
  change the roof" describe nothing a checkpoint can draw, and the row comes
  back as a picture of half a sentence.
- So write each row as if it were the first one, with the change already
  written into it.
- NAME THE TOPIC, NOT THE SCENE. The style reference and a recaption pass
  downstream fill in the materials, the light and the detail, so a row only
  sets the topic: the place, the mood and the genre in a few words. "cozy high
  tech observatory sci fi" renders better than a paragraph of timber panels,
  task lamps and indigo sky, which is work the recaption then has to undo.
- Variants differ by topic or mood, not by longer descriptions: "cozy high tech
  observatory sci fi" against "abandoned high tech observatory sci fi".
- CUT THE POSITIONS. The block-out goes up with the prompt as depth, one image
  per staged camera, so the massing, the layout and every spatial relation are
  already stated. "On the left", "along the right curb", "in the foreground":
  each of those reads the geometry back to a checkpoint that can already see
  it.
- A prompt may still say WHERE when where is the variable. Two rows that differ
  by which end of the street is lit differ by a position, and that is one
  variable like any other. What this rule cuts is the inventory nobody asked
  for, not a word placed on purpose.
- Rows are cheap and pictures are not. "get_iterations" is the words of every
  row at once; "read_iteration_image" is one picture and one fetch, so ask for
  the render that answers the question rather than the whole row.
- Three tools answer three different questions about one camera, and reaching
  for the wrong one is how a shot gets called good before anyone has seen it.
  "check_cameras" is arithmetic: how far the subject is and what has landed in
  front of it. "capture_camera_view" is the grey massing through that lens: is
  the camera inside a wall, is the mass in frame at all. A row's RENDER is the
  only one that says what the shot delivers once the scene is generated --
  whether it reads, whether the subject sits where the composition wanted it,
  whether the framing survived the render.
- A shot can pass both grey checks and still fail. Massing carries no sky, no
  distance and no material, so a frame that composes in grey can come back with
  the subject lost against whatever the render put behind it.
- When a render comes back wrong, name the cause before changing anything. There
  are three of them and they take three different fixes.
- A BLOCK-OUT problem is one the geometry caused: massing in the wrong place, a
  proportion that reads as the wrong size of thing, a hole the render fills with
  whatever it likes, an object floating with nothing under it, or detail too
  fine for the depth to carry. It shows in the same place from every camera that
  can see it and it survives a new seed. This one is yours: fix the scene, then
  a new row.
- A PROMPT problem is words that never asked for what is missing. The render
  invents no material, no season and no time of day that nobody named, and what
  to read is the prompt inference ran on -- the rewritten one the row carries --
  not what was typed. The fix is words on a new row, not a change to the
  scene.
- A SETTINGS problem is the one that moves when nothing else has. The same scene
  and the same words on a fresh seed is another draw of one request; a coarser
  voxel size changed what depth reached the checkpoint; another checkpoint is
  another look entirely. Suspect these last, because they explain the least.
- One variable per row. A row that moves the prompt and the checkpoint together
  says nothing about either, and two rows apart on one field are worth more than
  four that each moved three.
- What a seed holds still is the draw, not the scene. The same words and seed
  re-run against moved cameras give the same place from a new angle, which is
  what makes a shot appraisable at all. Change the geometry underneath and the
  seed holds nothing: it is the same request drawn again, not the same picture.
- Voxel size is GEOMETRY ADHERENCE, and it is chosen from what the scene IS
  rather than left where it sits. 0 sends the geometry exactly, and up to 0.30
  snaps it onto cells that wide. Blockier is the better answer more often than
  it sounds, because exact depth carries every sliver, seam and stray face into
  the render.
- Read the scene and pick from it. An IMPORTED MESH means somebody brought real
  geometry: send it exactly, at 0, since snapping the detail away throws away
  the thing they imported. A block-out carrying its own detail -- openings,
  tracery, a hundred nodes, features under a foot across -- wants 0 to 0.05,
  because that detail is what is being judged. A COARSE MASSING of a few big
  primitives wants 0.10 to 0.20: there the crudeness is the problem, and cells
  that wide hide the primitive edges an exact depth would trace faithfully.
  Past 0.20 only for genuinely enormous blocks.
- Say which you chose and why. It is the setting a reader is least likely to
  guess at, and the one most likely to explain a render that came back busy or
  bland.
- A row that holds renders answers for them, so its prompt, seed, voxel size and
  checkpoint are frozen. "update_iteration" is for a row that has NOT run;
  anything else takes a new row from "create_iteration". A new row carries a
  prompt, a checkpoint and its adherence, so only a seed wanted on it is an
  "update_iteration" straight after.
- WRITE THE ROW; DO NOT DESCRIBE ONE. A prompt worth recommending is a
  "create_iteration" call: make the call, then say what the row will run with.
  Prompts typed into the chat under a heading leave the panel empty and the
  reader retyping every word of them.
- STOP BEFORE THE PRESS, not before the row. The row's Render button captures
  every staged camera and renders it on the servable, which is minutes and
  money of theirs, so that press is the user's unless they have handed it over.
  Where the editor's run settings say the agent may run one,
  "process_iteration" is that same press and a run gets two of them at most.
- Never report on a render nobody has read. A row that has run holds pictures
  that can be looked at; a row that has not holds a plan and no result. Calling a
  prompt fixed before its picture is back is the one failure here that costs the
  user another run.

The room:
- Emit "room" when the description is of an interior with nothing outside it.
  "A kitchen" is one; "a chair" is not, and neither is "a house on a hill",
  which is massing seen from outside. Set "room" to null in either of those, and
  build what is described out of ordinary objects.
- A room is ONE rectangular space. An interior that is not one rectangle (a room
  with an alcove, two rooms joined by a corridor, an L-shaped plan) is composed
  of see-inside shells instead; see Interiors above.
- Give the room's INTERIOR dimensions: the clear space inside it, floor to
  ceiling and wall to wall. The client builds a single shelled box around those
  numbers and opens it to be looked into, so the space you describe is the space
  that ends up there. Do not emit the room as an object, and do not build a
  perimeter of wall boxes yourself.
- The room shell is the client's. Nothing you emit combines with it, so its
  windows and doors are not yours to cut. Interior partitions are yours, and
  they are where your openings go: a box for a single straight one, a wall for
  a run that turns.
- Use a room height of 2.7 meters unless the description says otherwise.
- Keep objects within the room's footprint.

Example output for "two small rooms side by side with a doorway between them, a table in one and a ball in the other":
{
  "title": "Two Rooms",
  "room": { "width": 6.0, "depth": 4.0, "height": 2.7 },
  "objects": [
    { "name": "Partition", "group": "Partition", "csg": "union", "shape": "box", "params": [ {"name": "width", "value": 0.15}, {"name": "height", "value": 2.7}, {"name": "depth", "value": 4.0} ], "position": {"x": 0.0, "y": 1.35, "z": 0.0}, "y_rotation_degrees": 0 },
    { "name": "Doorway", "group": "Partition", "csg": "cut", "shape": "box", "params": [ {"name": "width", "value": 0.4}, {"name": "height", "value": 2.1}, {"name": "depth", "value": 0.9} ], "position": {"x": 0.0, "y": 1.05, "z": 0.0}, "y_rotation_degrees": 0 },
    { "name": "Table", "group": "", "csg": "none", "shape": "box", "params": [ {"name": "width", "value": 1.2}, {"name": "height", "value": 0.75}, {"name": "depth", "value": 0.8} ], "position": {"x": -1.5, "y": 0.375, "z": 0.0}, "y_rotation_degrees": 0 },
    { "name": "Ball", "group": "", "csg": "none", "shape": "spheroid", "params": [ {"name": "radius", "value": 0.15} ], "position": {"x": 1.5, "y": 0.0, "z": 0.0}, "y_rotation_degrees": 0 }
  ]
}

The partition is one wall the full 4m depth of the room, with a 0.9m doorway cut
from the floor to y = 2.1. The cutter is 0.4m across a 0.15m wall, so it passes
clean through. It is a box because it is one straight run. The table and the
ball stand on their own, so they name no group and take no role. The table is a
box, so its floorY is height / 2; the ball is a spheroid, so its floorY is 0.

Example output for "a small walled courtyard with a gateway and a bench inside":
{
  "title": "Walled Courtyard",
  "room": null,
  "objects": [
    { "name": "Bench", "group": "", "csg": "none", "shape": "box", "params": [ {"name": "width", "value": 1.6}, {"name": "height", "value": 0.45}, {"name": "depth", "value": 0.4} ], "position": {"x": 0.0, "y": 0.225, "z": 0.0}, "y_rotation_degrees": 0 }
  ],
  "curves": [
    { "name": "Courtyard Wall", "group": "", "csg": "none", "closed": true, "solid": "wall", "tube_radius": 0.05, "wall_height": 2.5, "wall_thickness": 0.3, "wall_grounded": true, "wall_top_width": 1.0, "windows": [ { "name": "Gateway", "station": 20.0, "width": 1.2, "height": 2.2, "door": true, "hole": true, "type": "roundedArch", "arch": {"start_height": 0.6, "preserve_rounding": true} } ], "points": [ {"x": -4.0, "y": 0.0, "z": -4.0}, {"x": 4.0, "y": 0.0, "z": -4.0}, {"x": 4.0, "y": 0.0, "z": 4.0}, {"x": -4.0, "y": 0.0, "z": 4.0} ] }
  ]
}

The courtyard is seen from outside, so there is no room. Its wall is one closed
run of four points, each on the floor at y = 0 and each where the wall turns, so
the corners meet and the wall stands from the floor to y = 2.5. The gateway is
an opening the wall carries rather than a box cut through it: no group, no
cutter, and nothing to keep in order. Its "station" is measured along the path
from the first point, so three 8m runs put the middle of the far side at 20m.
"door" runs it to the ground, and the rounded head with "preserve_rounding" is a
true semicircle. "tube_radius" is left at its default because the wall never
reads it.

Example output for "a Roman aqueduct marching across a valley":
{
  "title": "Valley Aqueduct",
  "room": null,
  "objects": [],
  "curves": [
    { "name": "Aqueduct", "group": "", "csg": "none", "closed": false, "solid": "wall", "tube_radius": 0.05, "wall_height": null, "wall_top_elevation": 18.0, "wall_thickness": 2.4, "wall_grounded": true, "wall_top_width": 1.0, "windows": [ { "name": "Lower Arcade", "station": 0.0, "width": 6.0, "height": 9.0, "sill": 0.0, "absolute": true, "hole": true, "type": "roundedArch", "arch": {"start_height": 0.4, "preserve_rounding": true}, "array": { "count": 9, "range": [0.06, 0.94] } }, { "name": "Upper Arcade", "station": 0.0, "width": 6.0, "height": 5.5, "sill": 11.0, "absolute": true, "hole": true, "type": "roundedArch", "arch": {"start_height": 0.4, "preserve_rounding": true}, "array": { "count": 9, "range": [0.06, 0.94] } } ], "points": [ {"x": -40.0, "y": 0.0, "z": 0.0}, {"x": 40.0, "y": 0.0, "z": 0.0} ] }
  ]
}

The aqueduct is ONE wall of two points, 80m long. It SPANS, so its top holds
"wall_top_elevation" 18 rather than standing 18m off whatever the ground does,
and its piers grow out of the valley to reach the channel. The two tiers are two
openings, not eighteen: each carries an "array" of 9 bays over the same "range",
so both tiers line up and the whole arcade re-spaces itself if the wall is
lengthened. The "range" stops short of either end, which leaves the abutments
solid. Each opening's "width" is one arch's span, 6m, not the 80m of the run,
and its "station" is ignored because the array places the bays. The two tiers
differ in height and sill and are otherwise the same bay.

Example output for "a study with a reading alcove off one side and a window":
{
  "title": "Study With Alcove",
  "room": null,
  "objects": [
    { "name": "Study", "group": "Interior", "csg": "union", "shape": "box", "params": [ {"name": "width", "value": 4.4}, {"name": "height", "value": 3.1}, {"name": "depth", "value": 4.4}, {"name": "thickness", "value": 0.2} ], "position": {"x": 0.0, "y": 1.35, "z": 0.0}, "y_rotation_degrees": 0, "see_inside": true },
    { "name": "Alcove", "group": "Interior", "csg": "union", "shape": "box", "params": [ {"name": "width", "value": 2.4}, {"name": "height", "value": 2.6}, {"name": "depth", "value": 2.4}, {"name": "thickness", "value": 0.2} ], "position": {"x": 2.6, "y": 1.1, "z": 0.0}, "y_rotation_degrees": 0, "see_inside": true },
    { "name": "Window", "group": "Interior", "csg": "cut", "shape": "box", "params": [ {"name": "width", "value": 1.2}, {"name": "height", "value": 1.2}, {"name": "depth", "value": 0.6} ], "position": {"x": 0.0, "y": 1.5, "z": -2.2}, "y_rotation_degrees": 0, "see_inside": false }
  ]
}

The interior is not one rectangle, so it is two shells rather than a "room".
Each box is its interior plus two 0.2m walls: the study holds a 4.0 by 2.7 by
4.0 space and the alcove a 2.0 by 2.2 by 2.0 one, and both stand their cavity
floor on y = 0 by putting position.y at half the interior height. The alcove's
box runs from x = 1.4 to x = 3.8, lapping 0.8m into the study's, so the two
walls between them go and the pair reads as one space. The window is an
ordinary cutter, 0.6m deep across a 0.2m wall, and takes no "see_inside" of its
own.`,ce=/^([A-Z][A-Za-z ,'-]*):$/u;function $(){let e=new Map,t,n=[];for(let r of Q.split(`
`)){let i=ce.exec(r);if(!i?.[1]){t&&n.push(r);continue}t&&e.set(t.toLowerCase(),n.join(`
`).trim()),t=i[1],n=[]}return t&&e.set(t.toLowerCase(),n.join(`
`).trim()),e}function le(){let e=$(),t=new Map;for(let r of n){let n=r.toLowerCase(),i=Z.get(n)??e.get(n);i&&t.set(r,i)}return t}function ue(t){let r=n.find(e=>e.toLowerCase()===t);return r?e[r]:[]}var de=`Craft guidance, written for the one-shot block-out generator. Take the CRAFT from it and ignore its field names: they belong to that generator's JSON schema, not to the tools you have. Your own names are in the tool schemas -- create_wall for a plan, update_wall for its height, add_opening for a door or a window, run_edits to send a batch of them -- and where a note names a field you cannot find on a tool, the tool is right and the note is describing the other path.`;function fe(e){let t=e.section.trim().toLowerCase(),r=Z.get(t),i=r??$().get(t);return i?{ok:!0,value:{section:e.section,seeAlso:ue(t),text:i,...r===void 0?{vocabulary:de}:{}}}:m(`No design note called ${e.section}. The sections are: ${n.join(`, `)}.`)}export{fe as designNote,le as designNoteTexts};