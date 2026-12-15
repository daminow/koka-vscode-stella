module empty-editor

import vscode/editor
import lesson

// Run the student's action without opening VS Code.
pub fun empty-label() : total string
  with handler<vscode>
    fun active-document() Nothing
    fun write-line(_) ()
    ctl open-guide() resume(())
  current-file-label()
