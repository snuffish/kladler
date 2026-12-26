// What the demonstrations of the group Cloud sessions start from: the CSV export of shop-web's report list, which
// claude.ai works on from 09:02 until it is brought home.

import type { CloudRow } from "../../../main/cloud/cloud-sessions.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { BridgeData } from "../bridge.js";
import {
  CSV_BRIEF,
  CSV_DIFFS,
  cloudFolder,
  cloudRows,
  csvDone,
  csvHome,
  csvOnAzure,
  csvOpen,
  csvOpensPull,
  csvPullOnAzure,
} from "../cloud-csv-data.js";
import { cloudAsks, cloudRow } from "../cloud-data.js";
import { beforeCoordinator, clockAt } from "../coordinator-data.js";
import { calls, came, playedSession, writes } from "../played-session.js";
import { blank } from "../session-data.js";
import { list, type Start } from "../start.js";

/** The cloud sessions' rows in the window, as main tells it of them: `on` for its bridge, `are` for what it says next. */
function rows(first: CloudRow[]) {
  const told = new Set<(rows: CloudRow[]) => void>();
  let now = first;
  return {
    on: (fn: (rows: CloudRow[]) => void) => {
      told.add(fn);
      fn(now);
      return () => void told.delete(fn);
    },
    are: (next: CloudRow[]) => {
      now = next;
      for (const fn of told) fn(next);
    },
  };
}

const rowsOf = ({ cloud = [] }: BridgeData): CloudRow[] => cloud;

/** Home in shop-web, whose origin is at `repository`, and the row its first cloud session gets. */
const runs = (repository: string): Start => {
  const cloud = rows([]);
  return {
    data: {
      ...beforeCoordinator,
      folder: { ...cloudFolder, cloud: { repository, from: { branch: "main", ahead: 0 } } },
      cloudWork: csvOnAzure.cloudWork ?? {},
    },
    at: clockAt(9, 2),
    answers: (bridge) => {
      bridge.cloud.on = cloud.on;
      bridge.cloud.start = async (_, task) => {
        const row = cloudRow("csv", "Add a CSV export to the report list.", Date.now(), { task, repository });
        cloud.are([row]);
        return row.id;
      };
    },
    happens: {
      "Claude has pushed": () =>
        cloud.are(rowsOf(csvOnAzure).map((r) => ({ ...r, name: "Add a CSV export to the report list." }))),
    },
  };
};

export const starts: Record<string, () => Start> = {
  "a repository on GitHub": () => runs("acme/shop-web"),
  "a repository on Azure DevOps": () => runs("dev.azure.com/contoso/shop/shop-web"),
  "five in the cloud": () => ({ data: cloudRows, at: clockAt(9, 3) }),
  "it has pushed": () => {
    const cloud = rows(rowsOf(csvOpen));
    const asks = rowsOf(cloudAsks).map((r) => ({ ...r, readAt: clockAt(9, 16) }));
    return {
      data: csvOpen,
      at: clockAt(9, 16),
      answers: (bridge) => {
        bridge.cloud.on = cloud.on;
      },
      happens: { "Claude asks on the pull request": () => cloud.are(asks) },
    };
  },
  "it is done": () => {
    const cloud = rows(rowsOf(csvDone));
    const [atHome] = csvHome.sessions;
    if (!atHome) throw new Error("The CSV session isn't there");
    const answers = (bridge: MoonVaneBridge) => {
      bridge.cloud.on = cloud.on;
      bridge.cloud.home = async () => {
        list(csvHome.sessions);
        cloud.are(rowsOf(csvHome));
        return { session: atHome.id };
      };
    };
    return {
      data: { ...csvDone, said: { ...csvDone.said, [atHome.id]: [blank(atHome.cwd)] }, diffs: CSV_DIFFS },
      at: clockAt(9, 40),
      answers,
      happens: {
        "Claude reads the branch": () => {
          const here = playedSession(atHome.id);
          here.starts(CSV_BRIEF);
          here.goesOn(
            [
              ...calls("diff", "Bash", { command: "git diff main...HEAD" }),
              came("diff"),
              ...writes("m1", "The CSV export is whole: a writer, a button and tests. Nothing is left open."),
            ],
            () => here.ends(),
          );
        },
      },
    };
  },
  "done on Azure DevOps": () => {
    const cloud = rows(rowsOf(csvOpensPull));
    return {
      data: csvOpensPull,
      at: clockAt(9, 35),
      answers: (bridge) => {
        bridge.cloud.on = cloud.on;
        bridge.cloud.openPull = async () => cloud.are(rowsOf(csvPullOnAzure));
      },
    };
  },
};
