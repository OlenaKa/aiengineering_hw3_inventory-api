/**
 * `npm run user:create -- --email <email> --name <name> [--role admin|worker]`
 *
 * Creates a User through the Users module, so it applies the same rules as the
 * API. The password never comes from the arguments: it is asked in a hidden
 * prompt when stdin is a terminal, and is the first line of stdin otherwise.
 * Exit codes: 0 created, 1 refused, 2 wrong usage, 130 cancelled with Ctrl-C.
 */
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { loadConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { roles, type Role } from "../db/schema.js";
import {
  createUser,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  UserError,
  type NewUser,
  type UserErrorCode,
} from "../users.js";

const USAGE = `Usage: npm run user:create -- --email <email> --name <name> [--role ${roles.join("|")}]

Creates a User (a Worker unless --role admin is given) in the database at
DATABASE_PATH. The password is asked twice in a hidden prompt, or read from
the first line of stdin when stdin is not a terminal.`;

/** Ends the command with `message` on stderr and `exitCode`. */
class Failure extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
    this.name = "Failure";
  }
}

/** How each Role is written in output, as in the glossary. */
const roleNames: Record<Role, string> = { admin: "Admin", worker: "Worker" };

function usageFailure(reason: string): Failure {
  return new Failure(`${reason}\n\n${USAGE}`, 2);
}

const userErrorMessages: Record<UserErrorCode, (input: NewUser) => string> = {
  invalid_email: ({ email }) =>
    `Invalid email "${email}": it must look like name@example.com.`,
  invalid_name: () =>
    `Invalid name: it must be 1 to ${MAX_NAME_LENGTH} characters long.`,
  invalid_role: ({ role }) =>
    `Invalid Role "${role}": use ${roles.join(" or ")}.`,
  password_too_short: () =>
    `The password is too short: it must be at least ${MIN_PASSWORD_LENGTH} characters.`,
  password_too_long: () =>
    `The password is too long: it must be at most ${MAX_PASSWORD_LENGTH} characters.`,
  email_taken: ({ email }) =>
    `A User with the email "${email}" already exists.`,
};

/**
 * The User details from the arguments. The password is deliberately not one
 * of the options, so it never ends up in shell history or the process list.
 */
function parseArguments(args: string[]): Omit<NewUser, "password"> {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        email: { type: "string" },
        name: { type: "string" },
        role: { type: "string", default: "worker" },
      },
    }));
  } catch {
    // parseArgs' own message would repeat a stray argument, which may be the
    // password typed in the wrong place, so it is not shown.
    throw usageFailure(
      "Invalid arguments: only --email, --name and --role are accepted, each with a value.",
    );
  }
  const { email, name, role } = values;
  if (email === undefined || name === undefined) {
    const missing = [];
    if (email === undefined) missing.push("--email");
    if (name === undefined) missing.push("--name");
    throw usageFailure(`Missing ${missing.join(" and ")}.`);
  }
  return { email, name, role };
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    const password = await readFirstLine();
    if (password === undefined) {
      throw new Failure(
        "No password given: stdin is not a terminal, so the password must be its first line.",
      );
    }
    return password;
  }
  const password = await promptHidden("Password: ");
  const repeated = await promptHidden("Repeat the password: ");
  if (password !== repeated) throw new Failure("The passwords do not match.");
  return password;
}

async function readFirstLine(): Promise<string | undefined> {
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    lines.close();
    return line;
  }
  return undefined;
}

/**
 * Reads one line from the terminal without echoing it. The prompt goes to
 * stderr, so that stdout carries only the result.
 */
function promptHidden(prompt: string): Promise<string> {
  const { stdin, stderr } = process;
  stderr.write(prompt);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (settle: () => void) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stderr.write("\n");
      settle();
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n" || char === "\u0004") {
          finish(() => resolve(value)); // Enter, or Ctrl-D
          return;
        }
        if (char === "\u0003") {
          // Raw mode turns Ctrl-C into input instead of SIGINT.
          finish(() => reject(new Failure("Cancelled.", 130)));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = Array.from(value).slice(0, -1).join(""); // Backspace
        } else if (char >= " ") {
          value += char;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function createAndPrintUser(input: NewUser): Promise<void> {
  const db = createDb(loadConfig().databasePath);
  try {
    const user = await createUser(db, input);
    console.log(
      `Created ${roleNames[user.role]} ${user.email} (id ${user.id})`,
    );
  } catch (error) {
    if (error instanceof UserError) {
      throw new Failure(userErrorMessages[error.code](input));
    }
    throw error;
  } finally {
    db.$client.close();
  }
}

async function main(): Promise<number> {
  try {
    const details = parseArguments(process.argv.slice(2));
    const password = await readPassword();
    await createAndPrintUser({ ...details, password });
    return 0;
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    console.error(error.message);
    return error.exitCode;
  }
}

process.exitCode = await main();
