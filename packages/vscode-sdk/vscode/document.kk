module vscode/document

import std/num/int32

// The JS adapter creates an immutable snapshot and retains live identities on its side.
pub type document-snapshot

pub extern uri(snapshot : document-snapshot) : string
  js inline "(#1).uri"

pub extern name(snapshot : document-snapshot) : string
  js inline "(#1).name"

pub extern first-line(snapshot : document-snapshot) : string
  js inline "(#1).firstLine"

extern version-int32(snapshot : document-snapshot) : int32
  js inline "(#1).version"

pub fun version(snapshot : document-snapshot) : int
  snapshot.version-int32.int
