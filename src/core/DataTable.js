// The data table a step gets as its last argument. Same methods as cucumber-js and
// playwright-bdd, and iterable over its rows: `for (const [text] of table)`.

export class DataTable {
	#rows;

	/** @param {string[][]} rows */
	constructor(rows) {
		this.#rows = rows.map((row) => [...row]);
	}

	/** All rows, the first one included. */
	raw() {
		return this.#rows.map((row) => [...row]);
	}

	/** All rows but the first (the header). */
	rows() {
		return this.raw().slice(1);
	}

	/** One object per row, keyed by the header: `[{ name: "ada", role: "admin" }]`. */
	hashes() {
		const [header = [], ...body] = this.#rows;
		return body.map((row) => Object.fromEntries(header.map((key, i) => [key, row[i]])));
	}

	/** A two-column table as an object: first column the keys, second the values. */
	rowsHash() {
		return Object.fromEntries(this.#rows.map((row) => {
			if (row.length !== 2) {
				throw new Error(`rowsHash() needs 2 columns, this row has ${row.length}: | ${row.join(" | ")} |`);
			}
			return row;
		}));
	}

	transpose() {
		return new DataTable(this.#rows[0]?.map((_, i) => this.#rows.map((row) => row[i])) ?? []);
	}

	[Symbol.iterator]() {
		return this.raw()[Symbol.iterator]();
	}

	toJSON() {
		return this.raw();
	}
}
