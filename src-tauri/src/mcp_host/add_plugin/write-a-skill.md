# Write a plugin skill

A plugin skill is `skills/<name>/SKILL.md` among the files you pass, as in the Agent Skills format. `<name>` is 1 to 64 lowercase letters, digits and hyphens, with no hyphen at either end and no two in a row; `add` refuses any other folder name. The brain reads the skill with `help("plugin:<name>")`.

The file opens with frontmatter between `---` lines:

- `name`: optional; when given, the same as the folder name.
- `description`: required. Front-load what the skill does, then when to use it. Give each branch one trigger, and keep the text within 1024 characters, aiming for 200 or fewer.
- `disable-model-invocation: true`: only the user runs the skill, with `/`; the brain never reaches it.
- `user-invocable: false`: hides the skill from `/`.
- `argument-hint`: plain words, such as `city name`.

In the body:

- Each step ends on an observable result: a tool answer, a file written, or the user's words.
- Material that only one branch needs goes in an `.md` file beside `SKILL.md` or in its `references/` folder, linked one level deep with a plain relative link, `[text](file.md)` or `[text](references/file.md)`. It is served as `help("plugin:<name>/<path>")`.
- Leave out what `help()` prints. Point to it instead.
