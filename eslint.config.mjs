// ESLint for GJS in GNOME Shell's code style (./dev lint). Style rules come from
// @stylistic, the way GNOME Shell's own lint config does it; no Prettier.
import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';

export default [
    {ignores: ['coverage/', '.stryker-tmp/', 'reports/']},
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: 'module',
            globals: {
                ...globals.es2024,
                ARGV: 'readonly', Debugger: 'readonly', imports: 'readonly', log: 'readonly',
                logError: 'readonly', print: 'readonly', printerr: 'readonly', console: 'readonly',
                global: 'readonly', TextDecoder: 'readonly', TextEncoder: 'readonly',
                setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
            },
        },
        plugins: {'@stylistic': stylistic},
        rules: {
            'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none'}],
            'eqeqeq': ['error', 'smart'],
            'prefer-const': 'error',
            'no-var': 'error',
            'curly': ['error', 'multi-or-nest', 'consistent'],
            '@stylistic/indent': ['error', 4, {SwitchCase: 0, ignoredNodes: [
                'ConditionalExpression',
                // GNOME's GObject.registerClass(\nclass Foo extends …) idiom keeps the class unindented.
                'CallExpression[callee.object.name=GObject][callee.property.name=registerClass] > ClassExpression:first-child',
            ]}],
            '@stylistic/quotes': ['error', 'single', {avoidEscape: true}],
            '@stylistic/semi': ['error', 'always'],
            '@stylistic/object-curly-spacing': ['error', 'never'],
            '@stylistic/array-bracket-spacing': ['error', 'never'],
            '@stylistic/comma-dangle': ['error', {arrays: 'always-multiline', objects: 'always-multiline',
                imports: 'always-multiline', exports: 'always-multiline', functions: 'never'}],
            '@stylistic/comma-spacing': 'error',
            '@stylistic/brace-style': ['error', '1tbs', {allowSingleLine: true}],
            '@stylistic/keyword-spacing': 'error',
            '@stylistic/space-before-blocks': 'error',
            '@stylistic/space-before-function-paren': ['error', {named: 'never', anonymous: 'always', asyncArrow: 'always'}],
            '@stylistic/space-infix-ops': 'error',
            '@stylistic/space-in-parens': 'error',
            '@stylistic/arrow-spacing': 'error',
            '@stylistic/key-spacing': 'error',
            '@stylistic/no-trailing-spaces': 'error',
            '@stylistic/no-multiple-empty-lines': ['error', {max: 2}],
            '@stylistic/eol-last': 'error',
            '@stylistic/max-len': ['error', {code: 120, ignoreUrls: true, ignoreStrings: true,
                ignoreTemplateLiterals: true, ignoreRegExpLiterals: true, ignoreComments: true}],
        },
    },
];
