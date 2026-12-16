import { tokenize, TokenType } from '@csstools/css-tokenizer'
import stylelint from 'stylelint'

const ruleName = 'anysave/no-comments'

const rule = () => (root, result) => {
  for (const [type, , index, end] of tokenize({ css: root.source.input.css })) {
    if (type !== TokenType.Comment) continue
    stylelint.utils.report({
      ruleName,
      result,
      node: root,
      index,
      endIndex: end + 1,
      message: 'Comments are not allowed',
    })
  }
}

rule.ruleName = ruleName
export default stylelint.createPlugin(ruleName, rule)
