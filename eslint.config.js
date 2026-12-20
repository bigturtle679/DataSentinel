import ts from 'typescript-eslint'
export default [{ignores:['**/dist/**','coverage/**','test-results/**','.local/**']}, ...ts.configs.recommended]
