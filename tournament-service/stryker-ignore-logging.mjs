/*
 * A Stryker ignorer (https://stryker-mutator.io/docs/stryker-js/disable-mutants/#using-an-ignore-plugin): no mutants
 * in `logger.*(...)` statements. Logging doesn't change what is saved, rejected or published, and asserting on log
 * lines would make the tests brittle. A plain object rather than declareValuePlugin, so it needs no import.
 */
export const strykerPlugins = [
  {
    kind: 'Ignore',
    name: 'logging',
    value: {
      shouldIgnore(path) {
        const expression = path.isExpressionStatement() ? path.node.expression : undefined;
        const callee = expression?.type === 'CallExpression' ? expression.callee : undefined;
        const object = callee?.type === 'MemberExpression' ? callee.object : undefined;
        if (object?.type === 'Identifier' && object.name === 'logger') {
          return 'Logging only';
        }
        return undefined;
      },
    },
  },
];
