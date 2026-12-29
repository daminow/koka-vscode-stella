module vscode/symbols

// The SDK supplies token boundaries. The extension decides the meaning.
pub type role

pub extern definition() : role
  js inline "'definition'"

pub extern reference() : role
  js inline "'reference'"

pub extern skip-symbol() : role
  js inline "'skip'"
