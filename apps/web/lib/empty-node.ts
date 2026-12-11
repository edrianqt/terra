// Browser stand-in for Node built-ins referenced (but only used under Node) by satellite.js's
// optional WebAssembly bulk propagator, which TERRA does not use. See DECISIONS D-022.
export const createRequire = () => () => ({});
const empty = {};
export default empty;
