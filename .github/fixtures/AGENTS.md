# Fixture instructions

Keep fixture expectations tied to the behavior they protect. When an existing
assertion fails, trace it to the behavior under test and fix that code. Change
the fixture expectation when the task explicitly changes the contract.

Choose one reproducer using the [contributing check table](../../docs/contributing.md#choosing-checks).
Follow the [snapshot update procedure](../../docs/dependency-contract.md#changing-the-contract)
for intentional changes to the packed consumer contract.
