import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { demoRepository } from "../../data/demo";
import { Applications } from "./Applications";
test("search and status combine", async () => {
  const user = userEvent.setup();
  render(<Applications rows={await demoRepository.list()} />);
  await user.type(screen.getByRole("searchbox"), "Linear");
  expect(screen.queryByText("Figma")).toBeNull();
  await user.selectOptions(screen.getByRole("combobox"), "Applied");
  expect(screen.getAllByText("Linear").length).toBeGreaterThan(0);
  expect(screen.queryByRole("cell", { name: "Offer" })).toBeNull();
});
