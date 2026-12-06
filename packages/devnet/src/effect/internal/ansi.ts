/**
 * @since 0.0.1
 */

// CSI sequences (colours, cursor movement: ESC [ … final byte) and OSC sequences (titles, hyperlinks: ESC ] … BEL
// or ESC \). anvil colours its banner when it thinks it writes to a terminal.
const escape = String.fromCharCode(27)
const bell = String.fromCharCode(7)
const sequences = new RegExp(`${escape}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${bell}${escape}]*(?:${bell}|${escape}\\\\))`, "g")

/**
 * Removes terminal escape sequences from a line.
 *
 * @internal
 */
export const stripAnsi = (line: string): string => line.replace(sequences, "")
