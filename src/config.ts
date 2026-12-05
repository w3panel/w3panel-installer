export const INSTALLER_VERSION = "0.2.4";

export const BRAND = "wtree Cloud";
export const CLI = "wtree-cloud";
export const DEFAULT_IMAGE = "ghcr.io/w3panel/w3panel";
export const DOCKER_VERSION = "28.5.0";
// Keep in step with TRAEFIK_VERSION in the panel's packages/server/src/setup/traefik-setup.ts.
export const TRAEFIK_IMAGE = "traefik:v3.8.0";
export const POSTGRES_IMAGE = "postgres:16";

export const SERVICE = "w3panel";
export const POSTGRES_SERVICE = "w3panel-postgres";
export const TRAEFIK_CONTAINER = "w3panel-traefik";
export const NETWORK = "w3panel-network";
export const POSTGRES_SECRET = "w3panel_postgres_password";
export const AUTH_SECRET = "w3panel_auth_secret";
export const CONFIG_DIR = "/etc/w3panel";
export const TRAEFIK_CONFIG = `${CONFIG_DIR}/traefik/traefik.yml`;
export const VOLUMES = ["w3panel-postgres", "w3panel"];

export interface Options {
	image: string;
	tag: string;
	registryUser: string;
	registryToken: string;
	advertiseAddr: string;
	swarmInitArgs: string[];
	endpointModeDnsrr: boolean;
	allowContainer: boolean;
	yes: boolean;
	purge: boolean;
}

export function registryHost(image: string): string {
	const first = image.split("/")[0] ?? "";
	return first.includes(".") || first.includes(":") ? first : "docker.io";
}

/** RELEASE_TAG as the panel expects it: release versions report "latest". */
export function releaseTag(tag: string): string {
	return /^v\d+\.\d+\.\d+$/.test(tag) ? "latest" : tag;
}
