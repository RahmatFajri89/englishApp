/* eslint-env node */
module.exports = {
  root: true,
  env: { browser: true, es2022: true, node: true },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true }
  },
  settings: { react: { version: '18.3' } },
  plugins: [
    '@typescript-eslint',
    'react',
    'react-hooks',
    'react-refresh'
  ],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react/recommended',
    'plugin:react/jsx-runtime',
    'plugin:react-hooks/recommended',
    'prettier'
  ],
  rules: {
    'react-refresh/only-export-components': [
      'warn',
      { allowConstantExport: true }
    ],
    '@typescript-eslint/consistent-type-imports': 'warn',
    '@typescript-eslint/no-unused-vars': [
      'warn',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
    ]
  },
  ignorePatterns: ['dist', 'node_modules', 'coverage', 'playwright-report'],
  overrides: [
    {
      // Task 21.3: lint guard storage privasi (Req 11.1).
      // Lapisan `domain/` WAJIB pure: tidak menyentuh DOM, IndexedDB,
      // `localStorage`/`sessionStorage`, fetch, atau `Date.now()`. Rule
      // ini menolak penggunaan API yang melanggar invariant tersebut.
      files: ['src/domain/**/*.ts', 'src/domain/**/*.tsx'],
      rules: {
        'no-restricted-globals': [
          'error',
          {
            name: 'localStorage',
            message:
              'domain/ harus pure: gunakan parameter atau panggil dari storage/* repo. Lihat Req 11.1.',
          },
          {
            name: 'sessionStorage',
            message:
              'domain/ harus pure: gunakan parameter atau panggil dari storage/* repo. Lihat Req 11.1.',
          },
          {
            name: 'indexedDB',
            message:
              'domain/ harus pure: akses IndexedDB hanya lewat storage/* repos.',
          },
          {
            name: 'fetch',
            message:
              'domain/ harus pure: HTTP fetch dilakukan di ai/* adapters.',
          },
        ],
        'no-restricted-properties': [
          'error',
          {
            object: 'window',
            property: 'localStorage',
            message: 'Jangan akses localStorage dari domain/. Lihat Req 11.1.',
          },
          {
            object: 'window',
            property: 'sessionStorage',
            message: 'Jangan akses sessionStorage dari domain/. Lihat Req 11.1.',
          },
          {
            object: 'Date',
            property: 'now',
            message:
              'domain/ harus deterministik: terima `now: Date` sebagai parameter.',
          },
        ],
      },
    },
  ]
};
