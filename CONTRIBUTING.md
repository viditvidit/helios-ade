# Contributing to Helios

Thanks for helping. Helios is maintained by one person, so the process below keeps reviews focused.

## Ideas come first

- **Features start in [Discussions → Ideas](https://github.com/viditvidit/helios-ade/discussions/categories/ideas).** Describe the problem and how you work today. Once an idea is accepted, it becomes an issue you can build against.
- **Bugs go in [Issues](https://github.com/viditvidit/helios-ade/issues/new/choose)** using the bug report form.
- **Questions go in [Discussions → Q&A](https://github.com/viditvidit/helios-ade/discussions/categories/q-a).**
- **Security problems** are reported privately, as described in [SECURITY.md](SECURITY.md).

Feature pull requests without an accepted idea will be closed, even if they work. That isn't a judgment of the code: every feature has to fit Helios's rules in [AGENTS.md](AGENTS.md) and be maintainable long term.

## Pull requests

- Fix one problem per pull request. If a pull request for the same problem is already open, comment there instead of opening another.
- Fill in the template: Problem, Change, Scope, Verification.
- Add before and after screenshots for UI changes to the pull request; don't commit them. Check light and dark themes.
- Update AGENTS.md and the owning READMEs when behavior, setup, or rules change.
- Don't bump versions or create tags. Releases are maintainer-managed.
- Code written with an AI agent is welcome. You're responsible for it: read it, run it, and explain it in the pull request.
- Every pull request needs the maintainer's review before it merges. Pull requests that stay in conflict with `main` and go quiet may be closed.

## Before you start coding

- Read [AGENTS.md](AGENTS.md) for the product and engineering rules, and the [glossary](GLOSSARY.md) before changing project, checkout, or participant behavior.
- Run Helios locally with the steps in the [README](README.md#run-helios-locally).

## Labels

Issues and pull requests use a type label (`bug`, `enhancement`, `documentation`, `question`), an area label such as `area: hub` or `area: workbench`, and an agent label when the change concerns one provider. `needs triage` marks new issues the maintainer hasn't looked at yet.

## License and name

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE). The Helios name and logo are covered by the [trademark policy](TRADEMARK.md).
