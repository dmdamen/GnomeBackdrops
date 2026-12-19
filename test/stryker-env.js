// Stryker (./dev mutants) names the active mutant in an environment variable and its
// instrumented code reads it from process.env, which GJS lacks: hand it over.
// Imported first by test/run.js and by test scripts that run in a child gjs.
import GLib from 'gi://GLib';

const mutant = GLib.getenv('__STRYKER_ACTIVE_MUTANT__');
if (mutant !== null)
    globalThis.process = {env: {__STRYKER_ACTIVE_MUTANT__: mutant}};
