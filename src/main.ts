import { parseArgs } from "node:util";
import { BRAND, CLI, DEFAULT_IMAGE, INSTALLER_VERSION, type Options } from "./config";
import { install, resetPassword, status, uninstall, update } from "./commands";
import { openLog, printError } from "./ui";

const HELP = `${CLI} ${INSTALLER_VERSION} — install and manage ${BRAND} on this server

Usage: ${CLI} <command> [options]

Commands
  install          Install Docker (if needed), Swarm, PostgreSQL, Traefik and ${BRAND}
  update           Switch the running ${BRAND} to another image tag (default: latest)
  uninstall        Remove ${BRAND}'s services (add --purge to delete its data too)
  status           Show ${BRAND}'s services and whether the dashboard answers
  reset-password   Reset the admin password
  version          Print the installer version

Options
  --version <tag>          Image tag to install or update to       [env W3PANEL_VERSION, default latest]
  --image <repository>     Image repository                        [env W3PANEL_IMAGE, default ${DEFAULT_IMAGE}]
  --registry-user <name>   Registry user for a private image       [env W3PANEL_REGISTRY_USER]
  --registry-token <token> Registry token (read:packages)          [env W3PANEL_REGISTRY_TOKEN]
  --advertise-addr <ip>    Swarm advertise address                 [env ADVERTISE_ADDR]
  --swarm-init-args <args> Extra 'docker swarm init' arguments     [env DOCKER_SWARM_INIT_ARGS]
  --dnsrr                  Use dnsrr endpoints (kernels without IPVS) [env ENDPOINT_MODE=dnsrr]
  --allow-container        Allow running inside a container (testing)
  --purge                  With uninstall: also delete the database, volumes and configuration
  -y, --yes                Don't ask for confirmation
  -h, --help               Show this help
`;

function parse(argv: string[]): { command: string; options: Options } {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: {
			version: { type: "string" },
			image: { type: "string" },
			"registry-user": { type: "string" },
			"registry-token": { type: "string" },
			"advertise-addr": { type: "string" },
			"swarm-init-args": { type: "string" },
			dnsrr: { type: "boolean", default: false },
			"allow-container": { type: "boolean", default: false },
			purge: { type: "boolean", default: false },
			yes: { type: "boolean", short: "y", default: false },
			help: { type: "boolean", short: "h", default: false },
		},
	});
	const env = process.env;
	const swarmArgs = values["swarm-init-args"] ?? env.DOCKER_SWARM_INIT_ARGS ?? "";
	return {
		command: values.help ? "help" : (positionals[0] ?? "help"),
		options: {
			image: values.image ?? env.W3PANEL_IMAGE ?? DEFAULT_IMAGE,
			tag: values.version ?? env.W3PANEL_VERSION ?? "latest",
			registryUser: values["registry-user"] ?? env.W3PANEL_REGISTRY_USER ?? "",
			registryToken: values["registry-token"] ?? env.W3PANEL_REGISTRY_TOKEN ?? "",
			advertiseAddr: values["advertise-addr"] ?? env.ADVERTISE_ADDR ?? "",
			swarmInitArgs: swarmArgs.split(/\s+/).filter(Boolean),
			endpointModeDnsrr: values.dnsrr || env.ENDPOINT_MODE === "dnsrr",
			allowContainer: values["allow-container"],
			yes: values.yes,
			purge: values.purge,
		},
	};
}

async function main(): Promise<void> {
	const { command, options } = parse(Bun.argv.slice(2));
	switch (command) {
		case "install":
			openLog(command);
			await install(options);
			break;
		case "update":
			openLog(command);
			await update(options);
			break;
		case "uninstall":
			openLog(command);
			await uninstall(options);
			break;
		case "status":
			await status();
			break;
		case "reset-password":
			await resetPassword(options);
			break;
		case "version":
			console.log(INSTALLER_VERSION);
			break;
		case "help":
			console.log(HELP);
			break;
		default:
			console.error(`Unknown command "${command}".\n`);
			console.log(HELP);
			process.exitCode = 2;
	}
}

try {
	await main();
} catch (error) {
	printError(error);
	process.exitCode = 1;
}
