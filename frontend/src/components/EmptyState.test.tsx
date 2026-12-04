import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import EmptyState from "./EmptyState";

afterEach(cleanup);

const renderIn = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("EmptyState", () => {
  it("说明为什么空", () => {
    renderIn(<EmptyState title="还没有技能" desc="简历里写的技能会出现在这里" />);
    expect(screen.getByText("还没有技能")).toBeTruthy();
    expect(screen.getByText("简历里写的技能会出现在这里")).toBeTruthy();
  });

  it("给了 to 就是跳转链接", () => {
    renderIn(<EmptyState title="暂无缺口" action={{ label: "去拷打室跑一局", to: "/p/x/grill" }} />);
    const link = screen.getByText("去拷打室跑一局") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/p/x/grill");
  });

  it("给了 onClick 就是按钮，并触发回调", () => {
    const onClick = vi.fn();
    renderIn(<EmptyState title="没有匹配的课程" action={{ label: "清空筛选", onClick }} />);
    const btn = screen.getByText("清空筛选");
    expect(btn.tagName).toBe("BUTTON");
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("没有动作时不渲染按钮", () => {
    const { container } = renderIn(<EmptyState title="空" />);
    expect(container.querySelectorAll("button, a").length).toBe(0);
  });
});
