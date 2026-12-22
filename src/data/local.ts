import Dexie from "dexie";
import {
  applicationSchema,
  type ApplicationRepository,
} from "../domain/application";
export function createLocalRepository(): ApplicationRepository {
  const database = new Dexie("careerlens:applications");
  database.version(1).stores({ applications: "id, applied" });
  return {
    async list() {
      const rows = await database
        .table("applications")
        .orderBy("applied")
        .reverse()
        .toArray();
      return applicationSchema.array().parse(rows);
    },
  };
}
