---
"devnet": patch
---

The error for a setup module enabled twice under one name now says to rename the second with `.as(newName)`, at the
type level and at runtime. The setup module guide shows one module enabled twice with different options and chains.
