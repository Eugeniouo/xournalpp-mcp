import { notebook } from "../test/support.mjs";

await notebook(new URL("../examples/circuits.xopp", import.meta.url), [
  { text: "Kirchhoff current law: the current entering a junction equals the current leaving it." },
  { text: "Ohm law: V = I × R" },
]);
