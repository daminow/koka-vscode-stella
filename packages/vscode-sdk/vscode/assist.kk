module vscode/assist

// One entry supplies both the completion and its plain-text hover.
pub type suggestion

pub extern suggest(label : string, description : string) : suggestion
  js inline "({ label: #1, description: #2 })"
