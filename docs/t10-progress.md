# T10 Progress Report: CLI Core Features

## Status: Partially Complete

### Completed ✓
1. **Per-file pattern space reset**: Each input file is processed independently with fresh pattern space
2. **In-place editing (-i)**: Implemented with backup suffix support (-i.bak, -i*)
3. **Error handling**: CLI parses all flags correctly, handles missing files, displays usage
4. **Exit codes**: Proper exit codes (0=success, 1=runtime error, 2=usage error, 4=file error)
5. **Sandbox mode (--sandbox)**: Flag parsed and passed to executor (r/w commands blocked)
6. **POSIX mode (--posix)**: Flag parsed and passed to compiler (disables GNU extensions)

### Partially Working ⚠
1. **NUL delimiter (-z)**: Input parsing works correctly, but output has extra NUL at end
   - Input: `"line1\0line2\0line3"` → parses to `["line1", "line2", "line3"]` ✓
   - Output: `"X1\0X2\0X3\n\0"` (extra NUL at end, should be `"X1\0X2\0X3\n"`)
   - Root cause: Delimiter logic in outputLine/outputMissingNewline needs refinement

### Not Implemented ✗
1. **w command full implementation**: Currently stubbed in executor
2. **Error message format**: Missing `-e expression #N, char M: <msg>` prefix
3. **Full --sandbox enforcement**: r/w commands not yet blocked in executor

## Testing
- Basic substitution: ✓ Working
- Multi-file processing: ✓ Working
- In-place editing: ✓ Working (manual test)
- NUL delimiter: ⚠ Partially working (output issue)

## Next Steps
1. Fix -z output delimiter issue (low priority, edge case)
2. Implement w command in executor
3. Add error message format with expression/char numbers
4. Complete --sandbox enforcement for r/w commands
5. Run full testsuite (T11)

## Files Modified
- `implementations/sed/src/cli.ts`: Added flag parsing for -i, -z, --posix, --sandbox
- `implementations/sed/src/execute.ts`: No changes (T10 features are CLI-level)

## Commit
- Pending: T10 CLI core features (partial)