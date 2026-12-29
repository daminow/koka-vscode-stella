module vscode/diagnostics

// The adapter maps a fragment to UTF-16 columns. For repeated fragments,
// the at variants accept the exact text to the left of the target.
pub type issue

pub extern problem(fragment : string, message : string) : issue
  js inline "({ fragment: #1, message: #2 })"

pub extern fix(fragment : string, message : string, title : string, replacement : string) : issue
  js inline "({ fragment: #1, message: #2, title: #3, replacement: #4 })"

pub extern problem-at(before : string, fragment : string, message : string) : issue
  js inline "({ before: #1, fragment: #2, message: #3 })"

pub extern fix-at(before : string, fragment : string, message : string, title : string, replacement : string) : issue
  js inline "({ before: #1, fragment: #2, message: #3, title: #4, replacement: #5 })"

// Reuse a line formatter as a quick fix without computing offsets.
pub extern fix-line(corrected : string, message : string, title : string) : issue
  js inline "({ corrected: #1, message: #2, title: #3 })"
