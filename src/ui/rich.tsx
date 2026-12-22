/** Translated text with a React node in place of one {placeholder}, wherever the language puts it in the sentence */
export function rich(text: string, name: string, node: React.ReactNode) {
  const [before, after = ''] = text.split(`{${name}}`)
  return (
    <>
      {before}
      {node}
      {after}
    </>
  )
}
