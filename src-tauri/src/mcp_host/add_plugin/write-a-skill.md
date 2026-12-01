# Write a plugin skill

A plugin skill is `skills/<folder>/SKILL.md` among the files you pass. The brain reads it with `help("plugin:<name>")`, where `<name>` is the skill's `name`.

The file opens with frontmatter between `---` lines:

- `name`: optional; the folder name when absent.
- `description`: required. Front-load what the skill does, then when to use it. Give each branch one trigger, and keep the text within 1024 characters, aiming for 200 or fewer.
- `disable-model-invocation: true`: only the user runs the skill, with `/`; the brain never reaches it.
- `user-invocable: false`: hides the skill from `/`.
- `argument-hint`: plain words, such as `city name`.

In the body:

- Each step ends on an observable result: a tool answer, a file written, or the user's words.
- Material that only one branch needs goes in a sibling `.md` file in the same folder, linked with a plain relative link, `[text](file.md)`. It is served as `help("plugin:<name>/<file>.md")`.
- Leave out what `help()` prints. Point to it instead.
