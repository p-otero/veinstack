---
name: vstack-setup
description: Read how a project starts and propose it to VeinStack - its parts, commands, ports and how it reaches and migrates its database - for the person to accept. Use when VeinStack finds no app in a project, does not know its database or the person asks for the proposal. Never starts the app, migrates or changes product code.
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
- **No database:** leave `database` out and say that there is none.
- **Neither Postgres nor SQLite:** propose also `create`, `copy` and `drop`, as below. Without them the person can only choose the shared database.

## Commands for another engine

VeinStack makes the databases of Postgres and SQLite by itself. For MySQL, MariaDB or any other it runs the commands you propose, on Windows, in `folder` of the main checkout and with the variables of its `.env` files. It writes in `{database}` a name of its own: lower case letters, digits and `_`.

```yaml
try:
  database:
    engine: mysql
    variables: { host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, name: DB_NAME }
    migrate: npm run db:migrate
    create: 'set "MYSQL_PWD=%DB_PASSWORD%"&& mysql -h %DB_HOST% -P %DB_PORT% -u %DB_USER% -e "CREATE DATABASE {database}"'
    copy: 'set "MYSQL_PWD=%DB_PASSWORD%"&& mysqldump -h %DB_HOST% -P %DB_PORT% -u %DB_USER% --single-transaction --routines --no-tablespaces --result-file="%TEMP%\{database}.sql" "%DB_NAME%"&& mysql -h %DB_HOST% -P %DB_PORT% -u %DB_USER% {database} < "%TEMP%\{database}.sql"&& del "%TEMP%\{database}.sql"'
    drop: 'set "MYSQL_PWD=%DB_PASSWORD%"&& mysql -h %DB_HOST% -P %DB_PORT% -u %DB_USER% -e "DROP DATABASE {database}"'
```

- `create` makes it empty, and fails if it exists. `copy` fills it with what the shared one has. `drop` deletes it. `create` and `drop` go together and `{database}` is in every one; leave `copy` out if you do not know how.
- Use the names of this project's variables and only those it has: no `-P` without a variable for the port. Never a password in a command, only its variable.
- Each command must fail when any step of it fails. That is why the copy goes through a file: with `|` a dump that breaks leaves an empty database that looks like a copy.
- `copy` only reads the shared one. Never `mysqldump --databases`: it writes the name of the shared one in the dump, and loading it would change that one.
- Prefer the command of the project when it has one that takes the name. When its whole address is in one variable that no client reads, that is the only way: without one, leave the three out and say so.
- Say in your answer which programs they need, such as `mysql` and `mysqldump`, and that you did not run them.

## The variable of the database

Check it twice: it is the mistake that costs data. VeinStack gives each task its own database through that variable. If the program reads another one and migrates when it starts, it migrates the shared database although the person chose a copy.

1. Follow it in the code, from the connection back to the variable: prefixes, profiles, default addresses, a second connection only for migrations.
2. Check that the migrations and the app use the same one. With two, propose neither as certain: tell the person.
3. Give in your answer the file and line where it is read. If you did not find it, propose the rest without `database`.

## Answer

In a few lines: what you proposed, where the variable of the database is read, and **what you could not find out**. End with: it waits in Environments, How it starts, and nothing has run.
