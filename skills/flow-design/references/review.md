# Review and validation

Read this reference when the request asks for a review, a quality check, or verification of a Flow Design change. For a review-only request, inspect and report without changing the product, tests, configuration, or published Registry. A request to implement a fix is a separate authorization.

Keep a review-only checkout unchanged, including untracked files and ignored caches. Use read-only tools or run previews from an isolated copy. Direct screenshots, traces, build output, and tool logs outside the reviewed checkout.

## Rendered inspection

**MUST:** Look at the screen in a browser; reading the code does not replace this. For a review-only request, also prove that the browser tool writes nothing into the project:

1. Start the application if it is needed and not running yet, from an isolated copy. Then create an empty marker file in a new folder outside the project.
2. Open a page with the tool and take one screenshot. If the tool saves it as a file, the file must be outside the project.
3. List the project files written since then: `find <project>/ -type f -newer <marker> -not -path '*/.git/*'`. Files of the running application, such as a build cache, do not count. If the tool wrote a file, leave it, name it in the report, and set another output folder for the tool; if that is not possible, stop using the browser.
4. Make the list again after the inspection.

If the screen cannot be inspected in a browser, review the source and state at the top of the report that the screen was not inspected.

## Review order

Follow the Flow Design sequence: **purpose → users → structure → order → interaction → appearance → implementation → verification**. Start by identifying the user's goal, the current product constraints, and the authorized change. A visual judgment alone cannot establish whether a workflow works.

1. **Purpose and users:** State the task the user must complete, their context, and any known permissions. Mark assumptions as assumptions.
2. **Structure and order:** Check that necessary information and actions exist, related items are grouped, and the sequence supports the task. Do not remove necessary functions merely to simplify the screen. Report text that repeats what the UI already shows or that was moved into a tooltip or collapsed section without value, a visible sentence for a pending state, a field, control, or status area whose height changes between states, and a list, table, or panel given a fixed height, an inner scroll area, or blank space to keep one height; report a missing item from the keep list in [Text and states](philosophy.md#text-and-states--文言と状態の表示) at the severity of the affected task. The amount of removed text is not a quality measure.
3. **Interaction:** Exercise initial, loading, empty, valid, invalid, partial, failed, and unknown states that apply. Check duplicate action prevention, recovery, focus order, keyboard activation, names and descriptions for controls, and confirmation for consequential actions.
4. **Appearance:** Inspect visual hierarchy, spacing, typography, color roles and contrast, alignment, and motion. Check a narrow (320–390 CSS px) and a wide viewport, including horizontal scrolling of the page with everything that opens or expands open, one at a time. Preserve an existing product's brand tokens and established patterns unless the requested scope includes changing them.
5. **Implementation:** Compare the implementation to the relevant fixed-version Flow Design component, Pattern, or Page documentation. For an ordinary Button decision, use the Button component documentation and relevant Registry entry; do not load Pages solely for that decision. Inspect dependencies, accessibility semantics, and state handling. Do not assume a copied component or external API is current.
6. **Verification:** Record the exact revision, commands, exit codes, browser and viewport, observed state, and evidence path. Name the narrow and the wide window size, and the operations performed with the pointer and with the keyboard. Distinguish source inspection from executed behavior and from visual inspection.

## Authority and sources

- `MUST`: Respect the request's authorization. A review-only task makes no changes. Never modify a backend, authentication, database, business policy, or published Registry on the basis of a UI review alone. Do not call a production API from a fixture or test.
- `MUST`: Use the repository's existing documents as the source of truth. When referring to the public source, use a blob/raw URL at the release commit of the [Registry pin](../SKILL.md#registry-pin); when referring to the published Registry use `<registry>/`. Check the applicable manifest hash if a generated artifact is used. A failed fetch or hash mismatch is a failure or an unverified area, not a pass.
- `MUST`: Before full repository verification, follow [`docs/web/pages/reference-contract.md#全件の検品`](https://github.com/ISSEI51/flow-design/blob/cc30f80de8f6e5cf6aa1d4dd964a0edf3ec74dd7/docs/web/pages/reference-contract.md#全件の検品), including its failure response and shared lock. Do not relax expectations, add a skip/retry, or repeat an unexplained failure until it passes.
- `SHOULD`: Read only the references needed for the task: philosophy for principles, design for flow and presentation, registry for selection and dependencies, implementation for code, and this reference for review. Record which were opened.
- `MAY`: Propose alternatives when evidence supports them, but label them as proposals and state their effect on the task.

## Finding format

For each actionable finding, give a stable identifier and:

| Field | Required content |
| --- | --- |
| Severity | **Critical**: unsafe or irreversible action, exposed sensitive data, or task blocked for all affected users. **High**: core task blocked or materially incorrect, including keyboard users. **Medium**: task remains possible but requires avoidable work or gives misleading feedback. **Low**: limited polish or isolated inconsistency. |
| Evidence | Exact file and line, route and state, reproduction steps, expected and observed behavior, and screenshot/log path when available. |
| Cause | State confirmed by inspection or execution; otherwise write “not established.” |
| Impact | Which task, users, and states are affected. Do not infer broad impact from one observed viewport. |
| Recommendation | A concrete correction within the authorized scope; identify any decision that needs product ownership. |

Report commands that failed with their exit codes and raw evidence. List untested devices, browsers, assistive technologies, network conditions, and integration paths explicitly. A source-level check does not prove runtime behavior. A browser check does not prove production API behavior. Do not report the review as fully verified while a Critical or High finding remains unresolved.
