import { runImport } from "./cli.ts";

process.exit(runImport(process.argv.slice(2), process.env, (text) => console.log(text)));
