import { relations } from 'drizzle-orm';
import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

/**
 * PostGIS 3D Point column: geometry(PointZ, 0)
 * Accepts EWKT strings such as `SRID=0;POINT Z (1033.983 3007.700 99.800)`.
 */
export const geometryPointZ = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'geometry(PointZ, 0)';
  },
});

/**
 * PostGIS 3D Geometry column: geometry(GeometryZ, 0)
 * Accepts 3D EWKT strings such as `SRID=0;LINESTRING Z (...)`, `SRID=0;POLYGON Z (...)`, or `SRID=0;POINT Z (...)`.
 */
export const geometry3d = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'geometry(GeometryZ, 0)';
  },
});

/**
 * PostGIS 3D Polygon column: geometry(PolygonZ, 0)
 * Stores closed 3D Delaunay triangles as `SRID=0;POLYGON Z ((x1 y1 z1, x2 y2 z2, x3 y3 z3, x1 y1 z1))`.
 */
export const geometryPolygonZ = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'geometry(PolygonZ, 0)';
  },
});

/**
 * PostGIS 3D LineString column: geometry(LineStringZ, 0)
 * Stores 3D model breaklines as `SRID=0;LINESTRING Z (x1 y1 z1, x2 y2 z2, ...)`.
 */
export const geometryLineStringZ = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'geometry(LineStringZ, 0)';
  },
});

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cadDrawings = pgTable(
  'cad_drawings',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    currentLayer: text('current_layer').notNull().default('0'),
    units: text('units').notNull().default('Millimeters'),
    ltscale: doublePrecision('ltscale').notNull().default(1),
    dimStyleJson: jsonb('dim_style_json').notNull(),
    layerCount: integer('layer_count').notNull().default(0),
    pointCount: integer('point_count').notNull().default(0),
    lineCount: integer('line_count').notNull().default(0),
    entityCount: integer('entity_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('cad_drawings_user_uid_idx').on(table.userUid)],
);

export const cadLayers = pgTable(
  'cad_layers',
  {
    id: serial('id').primaryKey(),
    drawingId: integer('drawing_id')
      .notNull()
      .references(() => cadDrawings.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    colorJson: jsonb('color_json').notNull(),
    linetype: text('linetype').notNull().default('Continuous'),
    lineweight: doublePrecision('lineweight').notNull().default(25),
    isOn: boolean('is_on').notNull().default(true),
    frozen: boolean('frozen').notNull().default(false),
    locked: boolean('locked').notNull().default(false),
    pointCount: integer('point_count').notNull().default(0),
    lineCount: integer('line_count').notNull().default(0),
    entityCount: integer('entity_count').notNull().default(0),
  },
  (table) => [index('cad_layers_drawing_id_idx').on(table.drawingId)],
);

export const cadPoints = pgTable(
  'cad_points',
  {
    id: serial('id').primaryKey(),
    drawingId: integer('drawing_id')
      .notNull()
      .references(() => cadDrawings.id, { onDelete: 'cascade' }),
    layerId: integer('layer_id').references(() => cadLayers.id, { onDelete: 'set null' }),
    layerName: text('layer_name').notNull(),
    entityId: text('entity_id').notNull(),
    handle: text('handle').notNull(),
    linetype: text('linetype').notNull().default('ByLayer'),
    effectiveLinetype: text('effective_linetype').notNull().default('Continuous'),
    lineweight: doublePrecision('lineweight').notNull().default(-1),
    colorJson: jsonb('color_json').notNull(),
    x: doublePrecision('x').notNull(),
    y: doublePrecision('y').notNull(),
    z: doublePrecision('z').notNull().default(0),
    geom: geometryPointZ('geom').notNull(),
    markerSize: doublePrecision('marker_size'),
    zSourceLayer: text('z_source_layer'),
    zSourceText: text('z_source_text'),
    zSourceDistance: doublePrecision('z_source_distance'),
  },
  (table) => [
    index('cad_points_drawing_layer_idx').on(table.drawingId, table.layerName),
    index('cad_points_geom_gix').using('gist', table.geom),
  ],
);

export const cadEntities = pgTable(
  'cad_entities',
  {
    id: serial('id').primaryKey(),
    drawingId: integer('drawing_id')
      .notNull()
      .references(() => cadDrawings.id, { onDelete: 'cascade' }),
    layerId: integer('layer_id').references(() => cadLayers.id, { onDelete: 'set null' }),
    layerName: text('layer_name').notNull(),
    entityId: text('entity_id').notNull(),
    handle: text('handle').notNull(),
    entityType: text('entity_type').notNull(),
    linetype: text('linetype').notNull().default('ByLayer'),
    effectiveLinetype: text('effective_linetype').notNull().default('Continuous'),
    lineweight: doublePrecision('lineweight').notNull().default(-1),
    colorJson: jsonb('color_json').notNull(),
    geom: geometry3d('geom'),
    payloadJson: jsonb('payload_json').notNull(),
  },
  (table) => [
    index('cad_entities_drawing_layer_idx').on(table.drawingId, table.layerName),
    index('cad_entities_geom_gix').using('gist', table.geom),
  ],
);

export const cadDelaunayTriangles = pgTable(
  'cad_delaunay_triangles',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    drawingId: integer('drawing_id').references(() => cadDrawings.id, { onDelete: 'cascade' }),
    drawingName: text('drawing_name').notNull(),
    sourceLayer: text('source_layer').notNull(),
    outputLayer: text('output_layer').notNull(),
    triangleIndex: integer('triangle_index').notNull(),
    handle: text('handle').notNull(),
    p1x: doublePrecision('p1x').notNull(),
    p1y: doublePrecision('p1y').notNull(),
    p1z: doublePrecision('p1z').notNull(),
    p2x: doublePrecision('p2x').notNull(),
    p2y: doublePrecision('p2y').notNull(),
    p2z: doublePrecision('p2z').notNull(),
    p3x: doublePrecision('p3x').notNull(),
    p3y: doublePrecision('p3y').notNull(),
    p3z: doublePrecision('p3z').notNull(),
    area2d: doublePrecision('area_2d').notNull(),
    area3d: doublePrecision('area_3d').notNull(),
    slopePercent: doublePrecision('slope_percent').notNull(),
    zMin: doublePrecision('z_min').notNull(),
    zMax: doublePrecision('z_max').notNull(),
    zAvg: doublePrecision('z_avg').notNull(),
    geom: geometryPolygonZ('geom').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('cad_delaunay_user_layer_idx').on(table.userUid, table.drawingName, table.outputLayer),
    index('cad_delaunay_drawing_id_idx').on(table.drawingId),
    index('cad_delaunay_triangles_geom_gix').using('gist', table.geom),
  ],
);

export const cadBreaklines = pgTable(
  'cad_breaklines',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    drawingId: integer('drawing_id').references(() => cadDrawings.id, { onDelete: 'cascade' }),
    drawingName: text('drawing_name').notNull(),
    sourceLayer: text('source_layer').notNull(),
    outputLayer: text('output_layer').notNull(),
    breaklineIndex: integer('breakline_index').notNull(),
    handle: text('handle').notNull(),
    sourceHandle: text('source_handle').notNull(),
    sourceType: text('source_type').notNull(),
    closed: boolean('closed').notNull().default(false),
    vertexCount: integer('vertex_count').notNull(),
    segmentCount: integer('segment_count').notNull(),
    length2d: doublePrecision('length_2d').notNull(),
    length3d: doublePrecision('length_3d').notNull(),
    zMin: doublePrecision('z_min').notNull(),
    zMax: doublePrecision('z_max').notNull(),
    verticesJson: jsonb('vertices_json').notNull(),
    geom: geometryLineStringZ('geom').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('cad_breaklines_user_layer_idx').on(table.userUid, table.drawingName, table.outputLayer),
    index('cad_breaklines_drawing_id_idx').on(table.drawingId),
    index('cad_breaklines_geom_gix').using('gist', table.geom),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  drawings: many(cadDrawings),
  delaunayTriangles: many(cadDelaunayTriangles),
  breaklines: many(cadBreaklines),
}));

export const cadDrawingsRelations = relations(cadDrawings, ({ one, many }) => ({
  owner: one(users, {
    fields: [cadDrawings.userUid],
    references: [users.uid],
  }),
  layers: many(cadLayers),
  points: many(cadPoints),
  entities: many(cadEntities),
  delaunayTriangles: many(cadDelaunayTriangles),
  breaklines: many(cadBreaklines),
}));

export const cadDelaunayTrianglesRelations = relations(cadDelaunayTriangles, ({ one }) => ({
  owner: one(users, {
    fields: [cadDelaunayTriangles.userUid],
    references: [users.uid],
  }),
  drawing: one(cadDrawings, {
    fields: [cadDelaunayTriangles.drawingId],
    references: [cadDrawings.id],
  }),
}));

export const cadBreaklinesRelations = relations(cadBreaklines, ({ one }) => ({
  owner: one(users, {
    fields: [cadBreaklines.userUid],
    references: [users.uid],
  }),
  drawing: one(cadDrawings, {
    fields: [cadBreaklines.drawingId],
    references: [cadDrawings.id],
  }),
}));

export const cadLayersRelations = relations(cadLayers, ({ one, many }) => ({
  drawing: one(cadDrawings, {
    fields: [cadLayers.drawingId],
    references: [cadDrawings.id],
  }),
  points: many(cadPoints),
  entities: many(cadEntities),
}));

export const cadPointsRelations = relations(cadPoints, ({ one }) => ({
  drawing: one(cadDrawings, {
    fields: [cadPoints.drawingId],
    references: [cadDrawings.id],
  }),
  layer: one(cadLayers, {
    fields: [cadPoints.layerId],
    references: [cadLayers.id],
  }),
}));

export const cadEntitiesRelations = relations(cadEntities, ({ one }) => ({
  drawing: one(cadDrawings, {
    fields: [cadEntities.drawingId],
    references: [cadDrawings.id],
  }),
  layer: one(cadLayers, {
    fields: [cadEntities.layerId],
    references: [cadLayers.id],
  }),
}));
