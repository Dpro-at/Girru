# Shared contributor workflow

This is the public workflow for human contributors and coding assistants. Local private instructions may add constraints; they must never be copied into a public change.

1. Take a task from the [task board](https://github.com/orgs/Dpro-at/projects/3) or an agreed issue. Read the [contribution map](README.md) and choose the contribution type and owning repository.
2. Work on an `<area>/<task>` branch based on `develop`, for example `memory/add-button`, and open the pull request against `develop`. `main` receives `develop` once a week with each release. Branch names, commits and pull requests carry no tool or assistant names or attribution lines.
3. Inspect current source, nearby tests and existing extension points. Reuse the existing controller, service or contract instead of creating a parallel implementation.
4. Define the expected behaviour, acceptance checks and scope. Preserve unrelated work and user data.
5. Implement a focused change. Keep owner identity, grants, approvals and external-effect boundaries intact.
6. Run checks appropriate to the changed area using isolated fixtures. Report actual outcomes and remaining limits.
7. Update affected documentation and examples. Follow the repository review process before publishing.

## Documentation is part of completion

For every change, assess whether behaviour, configuration, API, permissions, installation, contribution instructions, package compatibility or repository links changed. Update affected documentation in the same change. If no update is needed, state why in the change summary or private handoff.

For cross-repository work, document compatibility and the release/consumption order in each affected repository. Distinguish local implementation, tested source, merged code and released availability. Do not advertise a Store preview as installable.

Use English for public project files. Keep secrets, machine-specific paths, internal planning and private signatures out of published material. Documentation examples must not bypass approvals or imply that a skill grants tools.

## Thank contributors after merging

Thank the contributor by name and mention what their work makes possible. If they have identified themselves as a company representative, check the related Store and community threads first. Invite the company once, after the merge. Respect a previous reply or decline. Keep any pending catalogue signature or release clear.

Adapt this example to the contribution.

> Thank you, @username, for [specific contribution and benefit]. We’ve merged your change into [branch]. [Mention any remaining release or signing step.]
>
> Would [company] like to join [Girru’s partners](https://girru.dev/partnership/)? You can email us from that page with the name, link and short description you authorize us to publish. If you’d like us to display your logo, please include the artwork and permission to use it.
>
> We’d also be happy to help you add a Girru setup guide to your site. Both invitations are optional.

## Handoff

Record what changed, checks performed, documentation impact, unresolved issues and the next action. Use the project's private handoff when available; do not require a public contributor to possess private files. Follow local authorisation rules for installations, servers, commits and publication.
