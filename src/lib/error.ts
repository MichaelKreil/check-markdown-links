import { styleText } from 'node:util';

export interface Source {
	filename: string;
	line: number;
}

export class CheckError {
	errType: string;
	sourceString: string;
	message: string;
	level: 'error' | 'warning';
	constructor(errType: string, sources: Source[], message: string, level: 'error' | 'warning' = 'error') {
		const mapFileSources = new Map<string, number[]>();
		sources.forEach((s) => {
			const entry = mapFileSources.get(s.filename);
			if (entry) {
				entry.push(s.line);
			} else {
				mapFileSources.set(s.filename, [s.line]);
			}
		});

		this.sourceString = Array.from(mapFileSources.entries())
			.map(([f, l]: [string, number[]]) => {
				return `${f} (L:${l.sort((a, b) => a - b).join(',')})`;
			})
			.join(', ');

		this.errType = errType;
		this.message = message;
		this.level = level;
	}
	print(): void {
		console.error(styleText(this.level === 'error' ? 'red' : 'yellow', `\n${this.errType}`));
		console.error('   ' + styleText('gray', 'Used in: ') + this.sourceString);
		console.error('   ' + styleText('gray', this.message));
		// Errors fail the run anyway; a warning would go unseen without an annotation.
		if (this.level === 'warning' && process.env.GITHUB_ACTIONS === 'true') {
			console.log(`::warning::${this.toString()}: ${this.message}`);
		}
	}
	toString(): string {
		return this.errType + ' in ' + this.sourceString;
	}
}

export class CheckErrors {
	errors: CheckError[] = [];
	warnings: CheckError[] = [];
	constructor() {}
	add(type: string, sources: Source[], message: string) {
		const error = new CheckError(type, sources, message);
		error.print();
		this.errors.push(error);
	}
	/** Something that couldn't be checked; doesn't fail the run. */
	warn(type: string, sources: Source[], message: string) {
		const warning = new CheckError(type, sources, message, 'warning');
		warning.print();
		this.warnings.push(warning);
	}
	isEmpty(): boolean {
		return this.errors.length === 0;
	}
}
