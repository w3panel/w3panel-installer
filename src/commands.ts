import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import {
	AUTH_SECRET,
	CONFIG_DIR,
	NETWORK,
	type Options,
	POSTGRES_IMAGE,
	POSTGRES_SECRET,
	POSTGRES_SERVICE,
	releaseTag,
	SERVICE,
	TRAEFIK_CONFIG,
	TRAEFIK_CONTAINER,
	TRAEFIK_IMAGE,
	VOLUMES,
} from "./config";
import {
	containerExists,
	dockerVersion,
	ensureDockerRunning,
	installDocker,
	networkExists,
	pullImage,
	registryLogin,
	secretExists,
	serviceContainer,
	serviceExists,
	swarmState,
} from "./docker";
import {
	commandExists,
	formatHost,
	insideContainer,
	isProxmoxLxc,
	isRoot,
	ok,
	osDescription,
	output,
	portInUse,
	privateIp,
	publicIp,
	randomSecret,
	run,
	sleep,
} from "./system";
import { blue, bold, dim, getLogPath, green, InstallError, red, Steps, yellow } from "./ui";

function requireLinuxRoot(options: Options): void {
	if (process.platform !== "linux") {
		throw new InstallError("wtree Cloud must be installed on Linux", [
			"Run this on the server you want to install wtree Cloud on.",
		]);
	}
	if (!isRoot()) {
		throw new InstallError("This must be run as root", ["Run it again with sudo."]);
	}
	if (insideContainer() && !options.allowContainer) {
		throw new InstallError("This looks like a Docker container, not a server", [
			"Run it on the host, or pass --allow-container if you really mean to.",
		]);
	}
}

const image = (options: Options) => `${options.image}:${options.tag}`;

export async function install(options: Options): Promise<void> {
	const started = Date.now();
	const steps = new Steps(10);
	let startFailed = false;

	steps.start("Checking system requirements");
	requireLinuxRoot(options);
	if (commandExists("docker") && (await serviceExists(SERVICE))) {
		steps.fail(
			new InstallError("wtree Cloud is already installed on this server", [
				"Use `wtree-cloud update` to change version, or `wtree-cloud uninstall` first.",
			]),
		);
	}
	for (const port of [80, 443, 3000]) {
		if (await portInUse(port)) {
			steps.fail(
				new InstallError(`Something is already using port ${port}`, [
					"wtree Cloud needs ports 80, 443 and 3000. Stop that service and try again.",
				]),
			);
		}
	}
	steps.ok(osDescription());

	steps.start("Docker");
	let docker: string;
	if (commandExists("docker")) {
		docker = `${await dockerVersion()} already installed`;
	} else {
		const installed = await installDocker();
		docker = `${await dockerVersion()} installed${installed === "latest" ? " (latest)" : ""}`;
	}
	if (!(await ensureDockerRunning())) {
		steps.fail(
			new InstallError("Docker is installed but its daemon isn't running", [
				"Start it with `systemctl start docker` (logs: `journalctl -u docker`) and run the installer again.",
			]),
		);
	}
	steps.ok(docker);

	// Pull before changing anything else, so a private image without a token stops the
	// install here with a clear message instead of leaving a service that can't start.
	steps.start("Panel image");
	const withAuth = await registryLogin(options);
	const pulled = await pullImage(image(options));
	if (pulled.ok) {
		steps.ok(`${image(options)}${withAuth ? ", logged in" : ""}`);
	} else if (await ok(["docker", "image", "inspect", image(options)])) {
		steps.warn("couldn't pull it, using the copy already on this server");
	} else {
		steps.fail(
			new InstallError(`Could not pull ${image(options)}`, [
				pulled.denied && !withAuth
					? "The image is private or doesn't exist. For a private image, pass a token with read:packages: W3PANEL_REGISTRY_USER=<user> W3PANEL_REGISTRY_TOKEN=<token>."
					: "Check the image name and tag, the token, and that this server can reach the registry.",
			]),
		);
	}

	const dnsrr = options.endpointModeDnsrr || isProxmoxLxc();
	const endpointMode = dnsrr ? ["--endpoint-mode", "dnsrr"] : [];

	steps.start("Docker Swarm");
	if ((await swarmState()) === "active") {
		steps.ok("already active, reusing it");
	} else {
		const advertise = options.advertiseAddr || (await privateIp()) || (await publicIp());
		if (!advertise) {
			steps.fail(
				new InstallError("Could not detect this server's IP address", [
					"Pass it with --advertise-addr <ip> (or ADVERTISE_ADDR=<ip>).",
				]),
			);
		}
		const initialized = await ok([
			"docker",
			"swarm",
			"init",
			"--advertise-addr",
			advertise,
			...options.swarmInitArgs,
		]);
		if (!initialized) steps.fail(new InstallError("Failed to initialize Docker Swarm"));
		steps.ok(`advertising ${advertise}${dnsrr ? ", dnsrr endpoints" : ""}`);
	}

	steps.start("Network");
	if (await networkExists(NETWORK)) {
		steps.ok("already exists");
	} else if (
		await ok(["docker", "network", "create", "--driver", "overlay", "--attachable", NETWORK])
	) {
		steps.ok("overlay, attachable");
	} else {
		steps.fail(new InstallError("Could not create the w3panel-network"));
	}

	steps.start("Secrets");
	mkdirSync(CONFIG_DIR, { recursive: true });
	// Root is the only writer: the panel and Traefik read these files as root.
	chmodSync(CONFIG_DIR, 0o755);
	for (const [name, value] of [
		[POSTGRES_SECRET, randomSecret(16)],
		[AUTH_SECRET, randomSecret(32)],
	] as const) {
		if (!(await secretExists(name))) {
			await run(["docker", "secret", "create", name, "-"], { input: value });
		}
	}
	steps.ok("stored as Docker secrets");

	steps.start("PostgreSQL");
	if (await serviceExists(POSTGRES_SERVICE)) {
		steps.ok("already running");
	} else if (
		await ok([
			"docker",
			"service",
			"create",
			"--name",
			POSTGRES_SERVICE,
			"--constraint",
			"node.role==manager",
			"--network",
			NETWORK,
			"--env",
			"POSTGRES_USER=w3panel",
			"--env",
			"POSTGRES_DB=w3panel",
			"--secret",
			`source=${POSTGRES_SECRET},target=/run/secrets/postgres_password`,
			"--env",
			"POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password",
			"--mount",
			"type=volume,source=w3panel-postgres,target=/var/lib/postgresql/data",
			...endpointMode,
			POSTGRES_IMAGE,
		])
	) {
		steps.ok(POSTGRES_IMAGE);
	} else {
		steps.warn("could not create the w3panel-postgres service");
		startFailed = true;
	}

	steps.start("wtree Cloud");
	const created = await ok([
		"docker",
		"service",
		"create",
		"--name",
		SERVICE,
		"--replicas",
		"1",
		"--network",
		NETWORK,
		"--mount",
		"type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock",
		"--mount",
		`type=bind,source=${CONFIG_DIR},target=${CONFIG_DIR}`,
		"--mount",
		"type=volume,source=w3panel,target=/root/.docker",
		"--secret",
		`source=${POSTGRES_SECRET},target=/run/secrets/postgres_password`,
		"--secret",
		`source=${AUTH_SECRET},target=/run/secrets/w3panel_auth_secret`,
		"--publish",
		"published=3000,target=3000,mode=host",
		"--update-parallelism",
		"1",
		"--update-order",
		"stop-first",
		"--constraint",
		"node.role == manager",
		...endpointMode,
		...(withAuth ? ["--with-registry-auth"] : []),
		"--env",
		`RELEASE_TAG=${releaseTag(options.tag)}`,
		"--env",
		`W3PANEL_IMAGE=${options.image}`,
		"--env",
		"POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password",
		"--env",
		"BETTER_AUTH_SECRET_FILE=/run/secrets/w3panel_auth_secret",
		image(options),
	]);
	if (created) {
		steps.ok(image(options));
	} else {
		steps.warn(`could not create the panel service from ${image(options)}`);
		startFailed = true;
	}

	steps.start("Traefik");
	if (await containerExists(TRAEFIK_CONTAINER)) {
		steps.ok("already running");
	} else {
		// The panel writes Traefik's config on its first start; Traefik needs it mounted.
		const deadline = Date.now() + 180_000;
		while (!existsSync(TRAEFIK_CONFIG) && Date.now() < deadline && !startFailed) {
			await sleep(2000);
		}
		if (!existsSync(TRAEFIK_CONFIG)) {
			steps.warn(`${TRAEFIK_CONFIG} never appeared, so Traefik wasn't started`);
			startFailed = true;
		} else if (
			await ok([
				"docker",
				"run",
				"-d",
				"--name",
				TRAEFIK_CONTAINER,
				"--restart",
				"always",
				"--network",
				NETWORK,
				"-v",
				`${TRAEFIK_CONFIG}:/etc/traefik/traefik.yml`,
				"-v",
				`${CONFIG_DIR}/traefik/dynamic:${CONFIG_DIR}/traefik/dynamic`,
				"-v",
				"/var/run/docker.sock:/var/run/docker.sock:ro",
				"-p",
				"80:80/tcp",
				"-p",
				"443:443/tcp",
				"-p",
				"443:443/udp",
				TRAEFIK_IMAGE,
			])
		) {
			steps.ok(TRAEFIK_IMAGE);
		} else {
			steps.warn("could not start w3panel-traefik");
		}
	}

	steps.start("Waiting for the dashboard");
	if (startFailed) {
		steps.warn("skipped, wtree Cloud didn't start");
	} else if (await waitForHealth(240_000)) {
		steps.ok("http://127.0.0.1:3000 is up");
	} else {
		steps.warn("not answering yet; check `wtree-cloud status`");
	}

	const publicAddress = options.advertiseAddr || (await publicIp());
	const privateAddress = await privateIp();
	const took = Math.round((Date.now() - started) / 1000);
	console.log("");
	if (startFailed) {
		console.log(`  ${red(bold("✗ Installation finished, but wtree Cloud did not start"))}  ${dim(`took ${took}s`)}`);
		console.log(`    Details are in ${bold(getLogPath() || "the log")}.\n`);
		process.exitCode = 1;
		return;
	}
	const headline =
		steps.warnings === 0
			? green(bold("✓ wtree Cloud is installed"))
			: yellow(bold(`⚠ wtree Cloud is installed, with ${steps.warnings} warning(s)`));
	console.log(`  ${headline}  ${dim(`${image(options)}, took ${took}s`)}\n`);
	console.log(`    Open the dashboard   ${blue(bold(`http://${formatHost(publicAddress || "<your-server-ip>")}:3000`))}`);
	if (privateAddress && privateAddress !== publicAddress) {
		console.log(`    On the same network  ${blue(`http://${privateAddress}:3000`)}`);
	}
	console.log(`\n    ${dim("Create your admin account there.")}\n`);
	console.log(`    ${dim("wtree Cloud — a TechNewWings product · https://technewwings.com")}\n`);
}

async function waitForHealth(timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const response = await fetch("http://127.0.0.1:3000/api/trpc/settings.health", {
				signal: AbortSignal.timeout(5000),
			});
			if (response.ok) return true;
		} catch {
			// Not up yet.
		}
		await sleep(3000);
	}
	return false;
}

export async function update(options: Options): Promise<void> {
	const steps = new Steps(3);
	requireLinuxRoot(options);
	if (!(await serviceExists(SERVICE))) {
		throw new InstallError("wtree Cloud isn't installed on this server", ["Run `wtree-cloud install` first."]);
	}

	steps.start(`Pulling ${image(options)}`);
	const withAuth = await registryLogin(options);
	const pulled = await pullImage(image(options));
	if (pulled.ok) {
		steps.ok();
	} else if (await ok(["docker", "image", "inspect", image(options)])) {
		steps.warn("couldn't pull it, using the copy already on this server");
	} else {
		steps.fail(
			new InstallError(`Could not pull ${image(options)}`, [
				pulled.denied && !withAuth
					? "The image is private or doesn't exist. For a private image, pass a token with read:packages: W3PANEL_REGISTRY_USER=<user> W3PANEL_REGISTRY_TOKEN=<token>."
					: "Check the tag, the token, and that this server can reach the registry.",
			]),
		);
	}

	steps.start("Updating the panel service");
	const updated = await ok([
		"docker",
		"service",
		"update",
		"--image",
		image(options),
		...(withAuth ? ["--with-registry-auth"] : []),
		"--env-add",
		`RELEASE_TAG=${releaseTag(options.tag)}`,
		"--env-add",
		`W3PANEL_IMAGE=${options.image}`,
		SERVICE,
	]);
	if (!updated) steps.fail(new InstallError("docker service update failed"));
	steps.ok(image(options));

	steps.start("Waiting for the dashboard");
	if (await waitForHealth(240_000)) steps.ok("up");
	else steps.warn("not answering yet; check `wtree-cloud status`");
	console.log(`\n  ${green(bold(`✓ wtree Cloud is running ${image(options)}`))}\n`);
}

export async function uninstall(options: Options): Promise<void> {
	requireLinuxRoot(options);
	if (!options.yes) {
		const what = options.purge
			? "wtree Cloud, its database, its volumes and /etc/w3panel (all wtree Cloud data)"
			: "the wtree Cloud, PostgreSQL and Traefik services (data volumes are kept)";
		process.stdout.write(`This removes ${what}. Type "yes" to continue: `);
		const answer = (await readLine()).trim();
		if (answer !== "yes") {
			console.log("Cancelled.");
			return;
		}
	}
	const steps = new Steps(options.purge ? 3 : 2);

	steps.start("Removing services");
	await run(["docker", "service", "rm", SERVICE, POSTGRES_SERVICE]);
	await run(["docker", "rm", "-f", TRAEFIK_CONTAINER]);
	// Swarm removes task containers in the background; the network and volumes stay in use
	// until they're gone.
	if (await waitForServiceContainersGone([SERVICE, POSTGRES_SERVICE], 120_000)) {
		steps.ok("panel, PostgreSQL and Traefik");
	} else {
		steps.warn("some containers are still stopping");
	}

	steps.start("Removing network");
	await run(["docker", "network", "rm", NETWORK]);
	steps.ok();

	if (options.purge) {
		steps.start("Deleting data");
		await run(["docker", "secret", "rm", POSTGRES_SECRET, AUTH_SECRET]);
		const removed = await ok(["docker", "volume", "rm", ...VOLUMES]);
		rmSync(CONFIG_DIR, { recursive: true, force: true });
		if (removed) {
			steps.ok("volumes and configuration");
		} else {
			steps.warn(`configuration deleted, but some volumes are still in use; run \`docker volume rm ${VOLUMES.join(" ")}\` later`);
		}
	}
	console.log(`\n  ${green(bold("✓ wtree Cloud has been removed"))}`);
	if (!options.purge) console.log(`    ${dim("Data volumes, secrets and configuration were kept; use --purge to delete them.")}`);
	console.log("");
}

async function waitForServiceContainersGone(services: string[], timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		let remaining = 0;
		for (const service of services) {
			const ids = await output([
				"docker",
				"ps",
				"-aq",
				"--filter",
				`label=com.docker.swarm.service.name=${service}`,
			]);
			if (ids) remaining++;
		}
		if (remaining === 0) return true;
		await sleep(2000);
	}
	return false;
}

async function readLine(): Promise<string> {
	for await (const line of console) return line;
	return "";
}

export async function status(): Promise<void> {
	if (!commandExists("docker")) {
		console.log("Docker isn't installed, so wtree Cloud isn't either.");
		process.exitCode = 1;
		return;
	}
	const services = await output([
		"docker",
		"service",
		"ls",
		"--filter",
		"name=w3panel",
		"--format",
		"{{.Name}}\t{{.Replicas}}\t{{.Image}}",
	]);
	const traefik = await output([
		"docker",
		"ps",
		"--filter",
		`name=^${TRAEFIK_CONTAINER}$`,
		"--format",
		"{{.Names}}\t{{.Status}}\t{{.Image}}",
	]);
	console.log(services || "No wtree Cloud services found.");
	if (traefik) console.log(traefik);
	const healthy = await waitForHealth(1);
	console.log(`Dashboard: ${healthy ? green("up") : red("not answering")} on port 3000`);
	if (!healthy) process.exitCode = 1;
}

export async function resetPassword(options: Options): Promise<void> {
	requireLinuxRoot(options);
	const container = await serviceContainer(SERVICE);
	if (!container) {
		throw new InstallError("No running panel container on this server");
	}
	const result = await run(["docker", "exec", container, "bun", "run", "reset-password"], {
		inherit: true,
	});
	process.exitCode = result.code;
}
