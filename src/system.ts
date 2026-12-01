import { existsSync, readFileSync } from "node:fs";
import { log } from "./ui";

export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface RunOptions {
	input?: string;
	/** Stream output to the terminal instead of only the log (e.g. `reset-password`). */
	inherit?: boolean;
	env?: Record<string, string>;
}

export async function run(cmd: string[], options: RunOptions = {}): Promise<RunResult> {
	log(`$ ${cmd.map(redactArg).join(" ")}`);
	const proc = Bun.spawn(cmd, {
		stdin: options.input !== undefined ? new TextEncoder().encode(options.input) : "ignore",
		stdout: options.inherit ? "inherit" : "pipe",
		stderr: options.inherit ? "inherit" : "pipe",
		env: { ...process.env, ...options.env },
	});
	const [stdout, stderr, code] = await Promise.all([
		options.inherit ? Promise.resolve("") : new Response(proc.stdout as ReadableStream).text(),
		options.inherit ? Promise.resolve("") : new Response(proc.stderr as ReadableStream).text(),
		proc.exited,
	]);
	if (stdout) log(stdout);
	if (stderr) log(stderr);
	if (code !== 0) log(`(exit ${code})`);
	return { code, stdout, stderr };
}

function redactArg(arg: string): string {
	return /token|password|secret/i.test(arg) && arg.includes("=") ? `${arg.split("=")[0]}=***` : arg;
}

export async function ok(cmd: string[], options: RunOptions = {}): Promise<boolean> {
	return (await run(cmd, options)).code === 0;
}

export async function output(cmd: string[]): Promise<string> {
	const result = await run(cmd);
	return result.code === 0 ? result.stdout.trim() : "";
}

export function commandExists(name: string): boolean {
	return Bun.which(name) !== null;
}

export function isRoot(): boolean {
	return typeof process.getuid === "function" && process.getuid() === 0;
}

export function osDescription(): string {
	let name = "";
	try {
		const release = readFileSync("/etc/os-release", "utf8");
		name = release.match(/^PRETTY_NAME="?([^"\n]*)"?/m)?.[1] ?? "";
	} catch {
		// Not every system has /etc/os-release.
	}
	return `${name || process.platform}, ${process.arch}`;
}

export function insideContainer(): boolean {
	return existsSync("/.dockerenv");
}

export function isProxmoxLxc(): boolean {
	if (process.env.container === "lxc") return true;
	try {
		return readFileSync("/proc/1/environ", "utf8").includes("container=lxc");
	} catch {
		return false;
	}
}

export async function portInUse(port: number): Promise<boolean> {
	if (commandExists("ss")) {
		const listening = await output(["ss", "-tulnH"]);
		return listening
			.split("\n")
			.some((line) => line.split(/\s+/).some((field) => field.endsWith(`:${port}`)));
	}
	try {
		const server = Bun.listen({ hostname: "0.0.0.0", port, socket: { data() {} } });
		server.stop(true);
		return false;
	} catch {
		return true;
	}
}

export async function privateIp(): Promise<string> {
	const lines = await output(["ip", "-o", "-4", "addr", "show", "scope", "global"]);
	for (const line of lines.split("\n")) {
		const fields = line.trim().split(/\s+/);
		const iface = fields[1] ?? "";
		const address = (fields[3] ?? "").split("/")[0] ?? "";
		if (/^(docker|br-|veth)/.test(iface)) continue;
		if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) return address;
	}
	return "";
}

export async function publicIp(): Promise<string> {
	const services = ["https://ifconfig.io", "https://icanhazip.com", "https://ipecho.net/plain"];
	for (const url of services) {
		try {
			const response = await fetch(url, {
				signal: AbortSignal.timeout(5000),
				headers: { "User-Agent": "curl/8" },
			});
			const ip = (await response.text()).trim();
			if (response.ok && /^[0-9a-f.:]+$/i.test(ip)) return ip;
		} catch {
			// Try the next service.
		}
	}
	return "";
}

export function randomSecret(bytes = 32): string {
	const data = crypto.getRandomValues(new Uint8Array(bytes));
	return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sleep(ms: number): Promise<void> {
	await Bun.sleep(ms);
}

export function formatHost(ip: string): string {
	return ip.includes(":") ? `[${ip}]` : ip;
}
