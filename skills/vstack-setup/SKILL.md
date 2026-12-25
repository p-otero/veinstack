---
name: vstack-setup
description: Read how a project starts and propose it to VeinStack - its parts, commands, ports, how it reaches and migrates its database and the services it needs beside it - for the person to accept. Use when VeinStack finds no app in a project, does not know its database or the person asks for the proposal. Never starts the app, migrates or changes product code.
---

# VeinStack Setup

You read and propose; only the person accepts, in VeinStack on their computer. Never accept it for them, by its HTTP API or by writing `$VSTACK_HOME/projects/*`.

1. Run `vstack try setup` in the project: what VeinStack knows already, and a proposal that waits. Propose only what is missing or wrong.
2. Read what says how it starts: its README, scripts, build and compose files, the code that reads the environment, and the **names** in its `.env` files.
3. Pipe the proposal to `vstack try setup --propose -` (or give it a file outside the repository). It is checked and kept; nothing runs. On an error, correct what it names. A later proposal replaces the one that waits.
4. Read what it prints about the database, correct it if it is not the one you expected, and answer.

## Never

- Start the app, install, migrate, connect to a database or run a project command to find something out.
- Copy a secret: no password, token or whole address, only the name of its variable. When you look at a `.env`, print the names alone: `sed -n 's/=.*//p' <file>`.
- Guess. What you did not read in the project stays out, and you say so.

## What goes where

Only the lines you need; paths count from the root of the project.

```yaml
try:
  prepare: [{ command: npm run build:shared, folder: packages/shared }]   # before each start; VeinStack installs packages itself
  parts:
    - name: api
      kind: api                 # web, api or desktop
      folder: apps/api
      command: ./gradlew bootRun   # {port} is the port VeinStack gives it
      portEnv: SERVER_PORT      # the variable it reads its port from, when it is not PORT
      ready: /health            # only a path that exists
  database:
    variable: API_DATABASE_URL  # the one with the whole address
    variables: { user: API_DATABASE_USER, password: API_DATABASE_PASSWORD }   # names, when they are apart
    migrate: npm run db:migrate # its own command, or migratesOnStart, never both
    folder: packages/db         # where that command runs
    migrations: [packages/db/changes]   # files or folders that change the database
    seed: npm run db:seed       # test data for an empty one, if there is a command
```

- **It migrates when it starts:** `migratesOnStart: api` in place of `migrate`, and `withoutMigrating: { API_MIGRATE: "off" }` only if you saw in its code or settings that this stops it.
- **Its address is in pieces:** `variables` with `host`, `port`, `name`, `user` and `password`, and `engine`, without `variable`.
- **No database:** write `database: none`. Without it, and without a card, VeinStack does not let an agent start the app.

## Databases for tasks

A task whose branch brings migrations gets a database of its own. For a shared one in Docker of this computer, of any engine, or in a SQLite file, VeinStack needs nothing else: it makes another one like it. When the shared one is on a **remote server**, or installed on this computer without Docker, say what an empty one is made with:

```yaml
try:
  database:
    variable: DATABASE_URL
    migrate: npm run db:migrate
    image: mysql:8.4              # the engine and version of the server, by its name in a registry
    imageEnv: { MYSQL_USER: "{user}", MYSQL_PASSWORD: "{password}", MYSQL_DATABASE: "{name}", MYSQL_RANDOM_ROOT_PASSWORD: "yes" }
```

- `imageEnv` has the variables with which **that image** makes its user and its database. VeinStack makes up `{user}`, `{password}` and `{name}`: never write a password, nor those of the remote server.
- `imagePort` and `imageData` only when the image does not declare its port and its data folder.
- Take the version from what the project says of its server, such as its compose or deployment files. If you did not find it, say so.
- It starts empty and runs every migration from the first one. If the history of the project is not whole, say so.

## Services beside the app

What the app needs next to it, such as its database, redis or a mailbox for tests, is in the Compose file of the project. VeinStack starts it once for every task, from the main checkout, after the person has read it.

```yaml
try:
  services:
    compose: compose.yaml       # from the root of the main checkout
    needs: [db, redis]          # only those without which the app does not start or cannot be tried
```

- **The project has a Compose file:** name it. Do not write another one nor change it; if something in it is in the way, say so.
- **It has none and needs one:** give its whole text in `composeFile`, beside `compose` and `needs`. VeinStack shows it to the person and writes it when they accept, never over another file.
  - Exact versions, taken from what the project says of its servers, and ports only for this computer: `"127.0.0.1:5432:5432"`.
  - A **named volume** for data, never a folder of the computer.
  - A password only as `${NAME}`, with a name that is in the `.env` of the main checkout. Say in your answer which names are missing there.
  - Only services: not the app, nor anything that builds it.
- **It needs none:** leave `services` out.

## The variable of the database

Check it twice: it is the mistake that costs data. VeinStack gives each task its own database through that variable. If the program reads another one and migrates when it starts, it migrates the shared database although the person chose a copy.

1. Follow it in the code, from the connection back to the variable: prefixes, profiles, default addresses, a second connection only for migrations.
2. Check that the migrations and the app use the same one. With two, propose neither as certain: tell the person.
3. Give in your answer the file and line where it is read. If you did not find it, propose the rest without `database`.

## Answer

In a few lines: what you proposed, where the variable of the database is read, and **what you could not find out**. End with: it waits in Environments, How it starts, and nothing has run.
