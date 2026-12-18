CREATE TABLE `adjuntos` (
	`id` text PRIMARY KEY NOT NULL,
	`solicitud_id` text,
	`documento_requerido_id` text,
	`nombre` text NOT NULL,
	`tipo_mime` text NOT NULL,
	`tamano` integer NOT NULL,
	`blob_key` text NOT NULL,
	`subido_por` text NOT NULL,
	`subido_en` integer NOT NULL,
	FOREIGN KEY (`solicitud_id`) REFERENCES `solicitudes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `adjuntos_sol_idx` ON `adjuntos` (`solicitud_id`);--> statement-breakpoint
CREATE TABLE `alertas_renovacion` (
	`poliza_numero` text NOT NULL,
	`umbral` integer NOT NULL,
	`enviada_en` integer NOT NULL,
	PRIMARY KEY(`poliza_numero`, `umbral`)
);
--> statement-breakpoint
CREATE TABLE `bitacora` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`en` integer NOT NULL,
	`usuario_id` text,
	`usuario_nombre` text NOT NULL,
	`ip` text,
	`entidad` text NOT NULL,
	`entidad_id` text,
	`accion` text NOT NULL,
	`antes` text,
	`despues` text
);
--> statement-breakpoint
CREATE INDEX `bitacora_en_idx` ON `bitacora` (`en`);--> statement-breakpoint
CREATE INDEX `bitacora_entidad_idx` ON `bitacora` (`entidad`,`entidad_id`);--> statement-breakpoint
CREATE TABLE `cargas_datalake` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`inicio` integer NOT NULL,
	`fin` integer,
	`estado` text NOT NULL,
	`fecha_corte` text,
	`detalle` text
);
--> statement-breakpoint
CREATE TABLE `documentos_requeridos` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`ramo_id` text,
	`tipo_movimiento` text,
	`obligatorio` integer DEFAULT true NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`ramo_id`) REFERENCES `ramos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `eventos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`solicitud_id` text NOT NULL,
	`en` integer NOT NULL,
	`usuario_id` text,
	`usuario_nombre` text NOT NULL,
	`accion` text NOT NULL,
	`comentario` text,
	`nivel` integer,
	FOREIGN KEY (`solicitud_id`) REFERENCES `solicitudes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `eventos_sol_idx` ON `eventos` (`solicitud_id`);--> statement-breakpoint
CREATE TABLE `gestion_renovaciones` (
	`poliza_numero` text PRIMARY KEY NOT NULL,
	`estado` text NOT NULL,
	`solicitud_id` text,
	`actualizada_en` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `intermediarios` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`nit` text,
	`oficina_id` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	`fecha_corte` text,
	FOREIGN KEY (`oficina_id`) REFERENCES `oficinas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `liquidaciones` (
	`id` text PRIMARY KEY NOT NULL,
	`periodo` text NOT NULL,
	`intermediario_id` text NOT NULL,
	`oficina_id` text NOT NULL,
	`ramo_id` text NOT NULL,
	`poliza_numero` text,
	`prima_recaudada` integer NOT NULL,
	`porcentaje_x100` integer NOT NULL,
	`valor` integer NOT NULL,
	`estado` text NOT NULL,
	`fecha_pago` text,
	`motivo_retencion` text,
	`fecha_corte` text
);
--> statement-breakpoint
CREATE INDEX `liq_inter_periodo_idx` ON `liquidaciones` (`intermediario_id`,`periodo`);--> statement-breakpoint
CREATE TABLE `matriz_reglas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version_id` integer NOT NULL,
	`ramo_id` text NOT NULL,
	`tipo_movimiento` text,
	`tipo_negocio` text,
	`valor_min` integer DEFAULT 0 NOT NULL,
	`valor_max` integer,
	`nivel` integer NOT NULL,
	FOREIGN KEY (`version_id`) REFERENCES `matriz_versiones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reglas_version_idx` ON `matriz_reglas` (`version_id`);--> statement-breakpoint
CREATE TABLE `matriz_versiones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`creada_en` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`creada_por` text,
	`nota` text,
	`vigente` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notificaciones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`usuario_id` text NOT NULL,
	`titulo` text NOT NULL,
	`mensaje` text NOT NULL,
	`enlace` text,
	`leida` integer DEFAULT false NOT NULL,
	`creada_en` integer NOT NULL,
	`correo` text DEFAULT 'pendiente' NOT NULL,
	`intentos_correo` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `notif_usuario_idx` ON `notificaciones` (`usuario_id`,`leida`);--> statement-breakpoint
CREATE INDEX `notif_correo_idx` ON `notificaciones` (`correo`);--> statement-breakpoint
CREATE TABLE `oficinas` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`codigo` text,
	`activa` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `parametros` (
	`clave` text PRIMARY KEY NOT NULL,
	`valor` text NOT NULL,
	`actualizado_en` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `polizas` (
	`numero` text PRIMARY KEY NOT NULL,
	`ramo_id` text NOT NULL,
	`producto_id` text,
	`tomador_nombre` text NOT NULL,
	`tomador_id` text NOT NULL,
	`intermediario_id` text,
	`oficina_id` text NOT NULL,
	`valor_asegurado` integer NOT NULL,
	`prima` integer NOT NULL,
	`vigencia_desde` text NOT NULL,
	`vigencia_hasta` text NOT NULL,
	`fecha_corte` text
);
--> statement-breakpoint
CREATE INDEX `polizas_vence_idx` ON `polizas` (`vigencia_hasta`);--> statement-breakpoint
CREATE INDEX `polizas_inter_idx` ON `polizas` (`intermediario_id`);--> statement-breakpoint
CREATE INDEX `polizas_oficina_idx` ON `polizas` (`oficina_id`);--> statement-breakpoint
CREATE TABLE `productos` (
	`id` text PRIMARY KEY NOT NULL,
	`ramo_id` text NOT NULL,
	`nombre` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`ramo_id`) REFERENCES `ramos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `ramos` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `secuencias` (
	`nombre` text PRIMARY KEY NOT NULL,
	`valor` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `solicitudes` (
	`id` text PRIMARY KEY NOT NULL,
	`tipo_movimiento` text NOT NULL,
	`ramo_id` text NOT NULL,
	`producto_id` text,
	`tipo_negocio` text NOT NULL,
	`tomador_nombre` text NOT NULL,
	`tomador_id` text NOT NULL,
	`intermediario_id` text,
	`oficina_id` text NOT NULL,
	`valor_asegurado` integer NOT NULL,
	`prima_estimada` integer DEFAULT 0 NOT NULL,
	`vigencia_desde` text NOT NULL,
	`vigencia_hasta` text NOT NULL,
	`poliza_numero` text,
	`descripcion` text NOT NULL,
	`estado` text NOT NULL,
	`nivel_requerido` integer NOT NULL,
	`nivel_actual` integer NOT NULL,
	`matriz_version_id` integer,
	`nivel_por_defecto` integer DEFAULT false NOT NULL,
	`asignada_en` integer NOT NULL,
	`recordatorio_nivel` integer DEFAULT 0 NOT NULL,
	`resultado` text,
	`condiciones` text,
	`poliza_expedida` text,
	`creada_por` text NOT NULL,
	`creada_en` integer NOT NULL,
	`actualizada_en` integer NOT NULL,
	FOREIGN KEY (`ramo_id`) REFERENCES `ramos`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`producto_id`) REFERENCES `productos`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`intermediario_id`) REFERENCES `intermediarios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`oficina_id`) REFERENCES `oficinas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`matriz_version_id`) REFERENCES `matriz_versiones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`creada_por`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sol_estado_idx` ON `solicitudes` (`estado`,`nivel_actual`);--> statement-breakpoint
CREATE INDEX `sol_oficina_idx` ON `solicitudes` (`oficina_id`);--> statement-breakpoint
CREATE INDEX `sol_inter_idx` ON `solicitudes` (`intermediario_id`);--> statement-breakpoint
CREATE INDEX `sol_creada_idx` ON `solicitudes` (`creada_en`);--> statement-breakpoint
CREATE TABLE `tipos_negocio` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usuarios` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`nombre` text NOT NULL,
	`rol` text NOT NULL,
	`oficina_id` text,
	`intermediario_id` text,
	`ramos` text DEFAULT '[]' NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	`creado_en` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`oficina_id`) REFERENCES `oficinas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`intermediario_id`) REFERENCES `intermediarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usuarios_email_unique` ON `usuarios` (`email`);