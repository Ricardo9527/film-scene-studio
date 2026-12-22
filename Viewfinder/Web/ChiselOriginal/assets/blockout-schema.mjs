const string = {type: 'string', minLength: 1, maxLength: 160};
const bool = {type: 'boolean'};
const number = (minimum, maximum, description) => ({type: 'number', minimum, maximum, description});
const integer = (minimum, maximum) => ({type: 'integer', minimum, maximum});
const oneOf = (...values) => ({type: 'string', enum: values});
const array = (items, minItems, maxItems) => ({type: 'array', items, minItems, maxItems});
const object = (properties, required) => ({type: 'object', properties, required, additionalProperties: false});
const id = description => ({...string, description: description + ' Use a scene ID or @ref from an earlier operation.'});
const ids = {type: 'array', items: id('Scene node.'), minItems: 1};
const vector = array(number(-100000, 100000), 3, 3);
const worldPosition = {...vector, description: 'World XYZ in meters.'};
const plan = minItems => ({
  type: 'array', items: vector, minItems,
  description: 'Ordered XYZ points in the new object’s local XZ plane, in meters. All Y values are zero. For a closed plan, omit the duplicate endpoint.',
});
const name = string;
const ref = {...string, description: 'Unique name for the new node within this batch. Reference it later as @name.'};
const parentID = id('Named ordinary group. Create it first with createGroup.');
const anchors = {name, ref, parentID, position: worldPosition};

export const blockoutSpecs = {
  createGroup: object(anchors, ['name']),
  groupNodes: object({ids, name, ref, parentID},
    ['ids','name']),
  reparentNode: object({id: id('Node to move.'), parentID: {...parentID, description: parentID.description + ' Omit to move to the scene root.'}},
    ['id']),
  duplicateNode: object({id: id('Node or group to duplicate.'), name, ref, parentID, position: worldPosition},
    ['id']),
  placeRelative: object({
    id: id('Node to move.'), targetID: id('Anchor node.'),
    relation: oneOf('left', 'right', 'front', 'behind'), distance: number(0.001, 10000, 'Pivot separation in meters.'),
    reference: {...oneOf('world', 'target'), description: 'World axes or anchor-oriented axes, without scale. +X is right, -Z is front.'},
    offset: {...vector, description: 'Extra XYZ offset in the selected reference frame, in meters.'},
    orient: oneOf('target', 'same_direction', 'none'),
  }, ['id', 'targetID', 'relation', 'distance']),
  arrange: object({
    ids: {...ids, minItems: 2},
    layout: oneOf('line', 'grid', 'circle', 'arc'), center: worldPosition,
    spacing: number(0.001, 10000, 'Spacing for a line or grid, in meters.'),
    radius: number(0.001, 10000, 'Radius for a circle or arc, in meters.'),
    columns: integer(1, 100000),
    arcDegrees: number(0.001, 360, 'Span of the arc in degrees. A full circle does not duplicate the endpoint.'),
    heading: number(-360, 360, 'Yaw in world degrees around +Y.'),
    facing: oneOf('center', 'outward', 'none'),
  }, ['ids', 'layout', 'center']),
  addWall: object({
    ...anchors, points: plan(2), closed: bool,
    height: number(0.05, 300, 'Wall height in local meters.'),
    thickness: number(0.01, 100000, 'Wall thickness in local meters.'),
  }, ['points','parentID']),
  addOpening: object({
    name, ref, wallID: id('Host wall or room.'),
    station: number(0, 100000, 'Opening center measured from the start of the wall, along its centerline, in local meters.'),
    width: number(0.01, 100000, 'Opening width in local meters.'),
    height: number(0.01, 300, 'Opening height in local meters.'),
    sill: number(0, 300, 'Sill height above the wall base in local meters.'),
    door: bool,
  }, ['wallID', 'station']),
  addRoof: object({
    ...anchors, points: plan(3),
    pitch: number(0, 3, 'Rise per unit run.'),
    overhang: number(0, 100000, 'Eave overhang in local meters.'),
    thickness: number(0.01, 100000, 'Roof thickness in local meters.'),
    ridgeAngle: number(-360, 360, 'Ridge direction in degrees.'),
  }, ['points','parentID']),
};
