/*
 * A Stryker ignorer (https://stryker-mutator.io/docs/stryker-js/disable-mutants/#using-an-ignore-plugin): no mutants
 * in `console.*(...)` statements. Logging doesn't change what is scored, stored or saved, and asserting on log lines
 * would make the tests brittle. As match-engine's (which skips `logger.*`). A plain object rather than
 * declareValuePlugin, so it needs no import.
 */
export const strykerPlugins = [
  {
    kind: "Ignore",
    name: "logging",
    value: {
      shouldIgnore(path) {
        const expression = path.isExpressionStatement() ? path.node.expression : undefined;
        const callee = expression?.type === "CallExpression" ? expression.callee : undefined;
        const object = callee?.type === "MemberExpression" ? callee.object : undefined;
        if (object?.type === "Identifier" && object.name === "console") {
          return "Logging only";
        }
        return undefined;
      },
    },
  },
];
