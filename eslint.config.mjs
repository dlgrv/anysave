import js from '@eslint/js'
import globals from 'globals'

const adapters = ['frameFor', 'overlayLayout', 'downloadMedia']
const ranking = ['displayedItem', 'resolveMedia', 'bestAvailable', 'measure', 'expiredMedia']
const tiktok = ['tikCDN', 'tikType']
const pinterest = ['pinId', 'pinType']
const stories = ['extraKind', 'extraTarget', 'storyIdentity']
const unused = { args: 'all', argsIgnorePattern: '^_$', reportUsedIgnorePattern: true }

const noComments = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    return {
      Program() {
        for (const { loc } of context.sourceCode.getAllComments()) {
          context.report({ loc, message: 'Comments are not allowed' })
        }
      },
    }
  },
}

function script(path, imports, exports = []) {
  return {
    files: [`extension/${path}.js`],
    languageOptions: { globals: Object.fromEntries(imports.map((name) => [name, 'readonly'])) },
    rules: exports.length
      ? {
          'no-unused-vars': [
            'error',
            {
              ...unused,
              reportUsedIgnorePattern: false,
              varsIgnorePattern: `^(${exports.join('|')})$`,
            },
          ],
        }
      : {},
  }
}

export default [
  { ignores: ['extension/vendor/**', 'build/**', 'dist/**', '.venv/**'] },
  js.configs.recommended,
  {
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
    plugins: { anysave: { rules: { 'no-comments': noComments } } },
    rules: {
      'anysave/no-comments': 'error',
      'array-callback-return': 'error',
      'consistent-return': 'error',
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-return-assign': 'error',
      'no-shadow': 'error',
      'no-unused-vars': ['error', unused],
      'no-var': 'error',
      'no-throw-literal': 'error',
      'prefer-const': 'error',
      'prefer-promise-reject-errors': 'error',
      radix: 'error',
    },
  },
  { files: ['**/*.mjs', '**/*.cjs'], languageOptions: { globals: globals.node } },
  {
    files: ['extension/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, browser: 'readonly' } },
  },
  script('shared/media', [], [...ranking, 'permalink', 'matchingItems', 'mediaType']),
  script('sites/instagram/stories', [], stories),
  script(
    'sites/instagram/instagram',
    [...ranking, ...stories, 'permalink', 'matchingItems', 'mediaType'],
    adapters,
  ),
  script('sites/threads/threads', [...ranking, 'mediaType'], adapters),
  script('sites/tiktok/tiktok-media', [], tiktok),
  script('sites/tiktok/tiktok', tiktok, adapters),
  script('sites/pinterest/pinterest-media', [], pinterest),
  script('sites/pinterest/pinterest', pinterest, adapters),
  script('sites/x/x-media', [], ['xAsset']),
  script('sites/x/x', ['xAsset'], adapters),
  {
    files: ['extension/ui/**/*.js'],
    rules: {
      'no-magic-numbers': ['error', { ignore: [0, 1], enforceConst: true, detectObjects: true }],
    },
  },
  script('ui/button', [], ['saveButton']),
  script('ui/overlay', [...adapters, 'saveButton']),
  script('shared/download', [], ['requestDownload', 'downloadError']),
  script('sites/*/*', ['requestDownload', 'downloadError']),
  script(
    'background/background',
    [
      ...tiktok,
      ...pinterest,
      'xAsset',
      'mediaType',
      'muxTracks',
      'fetchTrack',
      'save',
      'blobURL',
      'releaseBlob',
    ],
    ['download'],
  ),
  script('background/firefox', ['download'], ['fetchTrack', 'save', 'blobURL', 'releaseBlob']),
  script(
    'chrome/worker',
    ['chrome', 'importScripts', 'download'],
    ['fetchTrack', 'save', 'blobURL', 'releaseBlob'],
  ),
  script('chrome/offscreen', ['chrome']),
]
