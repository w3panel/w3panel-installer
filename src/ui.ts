import { appendFileSync, chmodSync, existsSync, writeFileSync } from "node:fs";

const tty = Boolean(process.stdout.isTTY) && process.env.TERM !== "dumb";
const color = tty && !process.env.NO_COLOR;

const paint = (code: string) => (text: string) =>
	color ? `\x1b[${code}m${text}\x1b[0m` : text;

export const bold = paint("1");
export const dim = paint("2");
export const green = paint("32");
export const yellow = paint("33");
export const red = paint("31");
export const blue = paint("34");

let logPath = "";

export function openLog(command: string): string {
	const candidates = ["/var/log/w3panel-install.log", "/tmp/w3panel-install.log"];
	for (const path of candidates) {
		try {
			if (!existsSync(path)) writeFileSync(path, "");
			chmodSync(path, 0o600);
			appendFileSync(path, `\n===== ${new Date().toISOString()}: wtree-cloud ${command} =====\n`);
			logPath = path;
			return path;
		} catch {
			// Not writable (e.g. not root yet); try the next location.
		}
	}
	return "";
}

export function log(text: string): void {
	if (!logPath) return;
	try {
		appendFileSync(logPath, text.endsWith("\n") ? text : `${text}\n`);
	} catch {
		// Logging must never stop an install.
	}
}

export function getLogPath(): string {
	return logPath;
}

export class InstallError extends Error {
	readonly hints: string[];

	constructor(message: string, hints: string[] = []) {
		super(message);
		this.hints = hints;
	}
}

export class Steps {
	private current = 0;
	private started = 0;
	private label = "";
	warnings = 0;

	constructor(private readonly total: number) {}

	start(label: string): void {
		this.current++;
		this.label = label;
		this.started = Date.now();
		log(`--- [${this.current}/${this.total}] ${label}`);
		if (!tty) console.log(`[${this.current}/${this.total}] ${label}`);
	}

	ok(detail = ""): void {
		this.line(green("✓"), detail);
	}

	warn(detail: string): void {
		this.warnings++;
		this.line(yellow("⚠"), detail);
	}

	fail(error: InstallError): never {
		this.line(red("✗"), "");
		throw error;
	}

	private line(symbol: string, detail: string): void {
		const seconds = Math.round((Date.now() - this.started) / 1000);
		const timing = seconds >= 2 ? `  ${seconds}s` : "";
		const prefix = dim(`[${this.current}/${this.total}]`);
		if (tty) {
			console.log(`  ${prefix} ${symbol} ${this.label.padEnd(30)} ${dim(detail + timing)}`);
		} else if (detail) {
			console.log(`  ${detail}`);
		}
		log(`    ${detail}`);
	}
}

export function printError(error: unknown): void {
	if (error instanceof InstallError) {
		console.error(`\n  ${red("Error:")} ${error.message}`);
		for (const hint of error.hints) console.error(`  ${dim("›")} ${hint}`);
	} else {
		console.error(`\n  ${red("Error:")} ${error instanceof Error ? error.message : String(error)}`);
	}
	const path = getLogPath();
	if (path) console.error(`  ${dim(`Full output: ${path}`)}`);
	console.error("");
}
