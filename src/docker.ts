import { unlinkSync, writeFileSync } from "node:fs";
import { DOCKER_VERSION, type Options, registryHost } from "./config";
import { commandExists, ok, output, run, sleep } from "./system";
import { InstallError } from "./ui";

export async function dockerVersion(): Promise<string> {
	const text = await output(["docker", "--version"]);
	return text.match(/Docker version ([^,]+)/)?.[1] ?? text;
}

/** Installs Docker with get.docker.com at a pinned version, falling back to latest. */
export async function installDocker(): Promise<string> {
	const response = await fetch("https://get.docker.com", { signal: AbortSignal.timeout(30_000) });
	if (!response.ok) {
		throw new InstallError("Could not download the Docker install script", [
			"Install Docker yourself (https://docs.docker.com/engine/install/) and run the installer again.",
		]);
	}
	const script = "/tmp/get-docker.sh";
	writeFileSync(script, await response.text());
	try {
		let installed = await ok(["sh", script, "--version", DOCKER_VERSION]);
		let version = DOCKER_VERSION;
		if (!installed || !commandExists("docker")) {
			installed = await ok(["sh", script]);
			version = "latest";
		}
		if (!installed || !commandExists("docker")) {
			throw new InstallError("Docker installation failed", [
				"Install Docker yourself (https://docs.docker.com/engine/install/) and run the installer again.",
			]);
		}
		if (commandExists("apt-mark")) {
			await run(["apt-mark", "hold", "docker-ce", "docker-ce-cli", "docker-ce-rootless-extras"]);
		}
		return version;
	} finally {
		unlinkSync(script);
	}
}

/** Starts the Docker daemon if it doesn't answer, and reports whether it answers afterwards. */
export async function ensureDockerRunning(): Promise<boolean> {
	if (await ok(["docker", "info"])) return true;
	if (commandExists("systemctl")) await run(["systemctl", "start", "docker"]);
	else if (commandExists("service")) await run(["service", "docker", "start"]);
	for (let attempt = 0; attempt < 15; attempt++) {
		if (await ok(["docker", "info"])) return true;
		await sleep(1000);
	}
	return false;
}

export async function swarmState(): Promise<string> {
	return output(["docker", "info", "--format", "{{.Swarm.LocalNodeState}}"]);
}

export async function serviceExists(name: string): Promise<boolean> {
	return ok(["docker", "service", "inspect", name]);
}

export async function containerExists(name: string): Promise<boolean> {
	return ok(["docker", "container", "inspect", name]);
}

export async function networkExists(name: string): Promise<boolean> {
	return ok(["docker", "network", "inspect", name]);
}

export async function secretExists(name: string): Promise<boolean> {
	return ok(["docker", "secret", "inspect", name]);
}

/** Logs in to the image's registry when a token is given; returns whether services need --with-registry-auth. */
export async function registryLogin(options: Options): Promise<boolean> {
	if (!options.registryToken) return false;
	const host = registryHost(options.image);
	const loggedIn = await ok(
		["docker", "login", host, "--username", options.registryUser || "token", "--password-stdin"],
		{ input: options.registryToken },
	);
	if (!loggedIn) {
		throw new InstallError(`Could not log in to ${host}`, [
			"Check W3PANEL_REGISTRY_USER and W3PANEL_REGISTRY_TOKEN (a token with read:packages).",
		]);
	}
	return true;
}

/** Name of the running container of a swarm service on this node, or "". */
export async function serviceContainer(service: string): Promise<string> {
	const ids = await output([
		"docker",
		"ps",
		"--filter",
		`label=com.docker.swarm.service.name=${service}`,
		"--format",
		"{{.ID}}",
	]);
	return ids.split("\n")[0] ?? "";
}

/** Pulls an image; `denied` is true when the registry refused access (private image, bad token). */
export async function pullImage(ref: string): Promise<{ ok: boolean; denied: boolean }> {
	const result = await run(["docker", "pull", ref]);
	const message = `${result.stdout}\n${result.stderr}`;
	return {
		ok: result.code === 0,
		denied: /denied|unauthorized|authentication required|not found/i.test(message),
	};
}
