import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  DynamoDBClient,
  ResourceNotFoundException,
  CreateTableCommand,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import {
  facilityId,
  initialState,
  type Audit,
  type State,
  type Token,
} from "../../../packages/shared/model";

export interface Repository {
  load(): Promise<State>;
  commit(before: State, after: State): Promise<boolean>;
  kind: string;
}
const pk = "FACILITY#" + facilityId;
const metaKey = "STATE";
const json = (value: unknown) => JSON.stringify(value);
type Metadata = Omit<State, "tokens" | "audit">;
interface Row {
  pk: string;
  sk: string;
  value: Metadata | Token | Audit;
}
function metadata({ tokens: _tokens, audit: _audit, ...rest }: State) {
  return rest;
}
export function dynamoClient(endpoint = process.env.DYNAMODB_ENDPOINT) {
  return new DynamoDBClient(
    endpoint
      ? {
          endpoint,
          region: "ap-south-1",
          credentials: { accessKeyId: "local", secretAccessKey: "local" },
        }
      : {},
  );
}
export class DynamoRepository implements Repository {
  kind = "dynamodb";
  private document: DynamoDBDocumentClient;
  constructor(
    private table: string,
    client = dynamoClient(),
  ) {
    this.document = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  private async head() {
    const response = await this.document.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk, sk: metaKey },
        ConsistentRead: true,
      }),
    );
    return response.Item?.value as Metadata | undefined;
  }
  async load() {
    // A strongly consistent Query is not a multi-page snapshot. Guard it with the facility revision.
    for (let attempt = 0; attempt < 12; attempt++) {
      const before = await this.head();
      if (!before) return initialState();
      const tokens: Token[] = [];
      const audit: Audit[] = [];
      let cursor: Record<string, unknown> | undefined;
      do {
        const result = await this.document.send(
          new QueryCommand({
            TableName: this.table,
            KeyConditionExpression: "pk = :pk",
            ExpressionAttributeValues: { ":pk": pk },
            ExclusiveStartKey: cursor,
            ConsistentRead: true,
          }),
        );
        for (const item of (result.Items as Row[]) || []) {
          if (item.sk.startsWith("TOKEN#")) tokens.push(item.value as Token);
          if (item.sk.startsWith("AUDIT#")) audit.push(item.value as Audit);
        }
        cursor = result.LastEvaluatedKey;
      } while (cursor);
      if ((await this.head())?.version === before.version)
        return {
          ...before,
          tokens,
          audit: audit.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id)),
        };
    }
    throw new Error("Could not read a stable DynamoDB snapshot");
  }
  async commit(before: State, after: State) {
    const changes: NonNullable<TransactWriteCommandInput["TransactItems"]> = [
      {
        Put: {
          TableName: this.table,
          Item: { pk, sk: metaKey, value: metadata(after) },
          ConditionExpression:
            before.version === 0
              ? "attribute_not_exists(pk)"
              : "#v.#r = :expected",
          ...(before.version > 0
            ? {
                ExpressionAttributeNames: { "#v": "value", "#r": "version" },
                ExpressionAttributeValues: { ":expected": before.version },
              }
            : {}),
        },
      },
    ];
    function collect<T extends { id: string }>(
      prefix: string,
      oldRows: T[],
      newRows: T[],
      table: string,
    ) {
      const old = new Map(oldRows.map((row) => [row.id, row]));
      for (const row of newRows) {
        if (json(old.get(row.id)) !== json(row))
          changes.push({
            Put: {
              TableName: table,
              Item: { pk, sk: prefix + row.id, value: row },
            },
          });
        old.delete(row.id);
      }
      for (const id of old.keys())
        changes.push({
          Delete: { TableName: table, Key: { pk, sk: prefix + id } },
        });
    }
    collect("TOKEN#", before.tokens, after.tokens, this.table);
    collect("AUDIT#", before.audit, after.audit, this.table);
    try {
      await this.document.send(
        new TransactWriteCommand({ TransactItems: changes }),
      );
      return true;
    } catch (error) {
      const failure = error as {
        name?: string;
        CancellationReasons?: { Code?: string }[];
      };
      if (
        failure.name === "TransactionConflictException" ||
        (failure.name === "TransactionCanceledException" &&
          failure.CancellationReasons?.some((reason) =>
            ["ConditionalCheckFailed", "TransactionConflict"].includes(
              reason.Code ?? "",
            ),
          ))
      )
        return false;
      throw error;
    }
  }
}

export async function ensureLocalTable(client: DynamoDBClient, table: string) {
  try {
    await client.send(
      new CreateTableCommand({
        TableName: table,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [
          { AttributeName: "pk", AttributeType: "S" },
          { AttributeName: "sk", AttributeType: "S" },
        ],
        KeySchema: [
          { AttributeName: "pk", KeyType: "HASH" },
          { AttributeName: "sk", KeyType: "RANGE" },
        ],
      }),
    );
  } catch (error) {
    if ((error as Error).name !== "ResourceInUseException") throw error;
  }
  await waitUntilTableExists({ client, maxWaitTime: 30 }, { TableName: table });
}

export async function sqliteRepository(file: string): Promise<Repository> {
  const { DatabaseSync } = await import("node:sqlite");
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS facilities(id TEXT PRIMARY KEY, version INTEGER NOT NULL, body TEXT NOT NULL)",
  );
  return {
    kind: "sqlite",
    async load() {
      const row = db
        .prepare("SELECT body FROM facilities WHERE id=?")
        .get(facilityId);
      return row ? (JSON.parse(row.body as string) as State) : initialState();
    },
    async commit(before, after) {
      if (before.version === 0)
        return (
          db
            .prepare("INSERT OR IGNORE INTO facilities VALUES (?, ?, ?)")
            .run(facilityId, after.version, json(after)).changes === 1
        );
      return (
        db
          .prepare(
            "UPDATE facilities SET version=?,body=? WHERE id=? AND version=?",
          )
          .run(after.version, json(after), facilityId, before.version)
          .changes === 1
      );
    },
  };
}
export async function bootstrap(repo: Repository) {
  try {
    const before = await repo.load();
    if (before.version === 0)
      await repo.commit(before, { ...before, version: 1 });
  } catch (error) {
    if (error instanceof ResourceNotFoundException)
      throw new Error("WarmWait DynamoDB table is unavailable", {
        cause: error,
      });
    throw error;
  }
}
