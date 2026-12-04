from pydantic import BaseModel, ConfigDict, Field, model_validator


class XDefense(BaseModel):
    interrogated: int = 0
    held: int = 0
    broken: int = 0


class Bullet(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1)
    text: str = Field(min_length=1)
    x_defense: XDefense = Field(default_factory=XDefense, alias="x-defense")


class Basics(BaseModel):
    name: str = Field(min_length=1)
    label: str = ""
    email: str = ""
    phone: str = ""
    gender: str = ""
    age: str = ""
    summary: str = ""
    photo: str = ""
    website: str = ""
    github: str = ""


class EducationItem(BaseModel):
    id: str = Field(min_length=1)
    school: str = ""
    degree: str = ""
    major: str = ""
    start: str = ""
    end: str = ""
    gpa: str = ""
    courses: list[str] = Field(default_factory=list)
    honors: list[str] = Field(default_factory=list)


class SkillItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    claimedLevel: str = "了解"
    verifiedLevel: str = ""
    lastVerifiedAt: str = ""
    detail: str = ""
    x_evidence: list[str] = Field(default_factory=list, alias="x-evidence")


class ExperienceItem(BaseModel):
    id: str = Field(min_length=1)
    org: str = ""
    role: str = ""
    start: str = ""
    end: str = ""
    summary: str = ""
    bullets: list[Bullet] = Field(default_factory=list)


class ProjectItem(BaseModel):
    id: str = Field(min_length=1)
    name: str = ""
    stack: list[str] = Field(default_factory=list)
    link: str = ""
    bullets: list[Bullet] = Field(default_factory=list)


class CustomItem(BaseModel):
    id: str = Field(min_length=1)
    heading: str = ""
    sub: str = ""
    meta: str = ""
    bullets: list[Bullet] = Field(default_factory=list)


class CustomSection(BaseModel):
    id: str = Field(min_length=1)
    title: str = ""
    items: list[CustomItem] = Field(default_factory=list)


class XMeta(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    schemaVersion: str = "1.0"
    profileId: str = ""
    updatedAt: str = ""
    hidden: list[str] = Field(default_factory=list)


class Resume(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    basics: Basics
    education: list[EducationItem] = Field(default_factory=list)
    skills: list[SkillItem] = Field(default_factory=list)
    experience: list[ExperienceItem] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    sections: list[CustomSection] = Field(default_factory=list)
    x_meta: XMeta = Field(default_factory=XMeta, alias="x-meta")

    @model_validator(mode="after")
    def unique_item_ids(self) -> "Resume":
        seen: set[str] = set()
        items: list[tuple[str, str]] = []
        for i, e in enumerate(self.education):
            items.append((f"education[{i}].id", e.id))
        for i, s in enumerate(self.skills):
            items.append((f"skills[{i}].id", s.id))
        for i, e in enumerate(self.experience):
            items.append((f"experience[{i}].id", e.id))
            for j, b in enumerate(e.bullets):
                items.append((f"experience[{i}].bullets[{j}].id", b.id))
        for i, p in enumerate(self.projects):
            items.append((f"projects[{i}].id", p.id))
            for j, b in enumerate(p.bullets):
                items.append((f"projects[{i}].bullets[{j}].id", b.id))
        for i, s in enumerate(self.sections):
            items.append((f"sections[{i}].id", s.id))
            for j, it in enumerate(s.items):
                items.append((f"sections[{i}].items[{j}].id", it.id))
                for k, b in enumerate(it.bullets):
                    items.append((f"sections[{i}].items[{j}].bullets[{k}].id", b.id))
        for loc, item_id in items:
            if item_id in seen:
                raise ValueError(f"条目 ID 重复: {item_id}（{loc}），每个可拷打条目必须带唯一稳定 ID")
            seen.add(item_id)
        return self

    def interrogatable_items(self) -> list[dict]:
        """所有可拷打条目（经历/项目的 bullet + 技能），供考点生成器使用。"""
        out: list[dict] = []
        for e in self.experience:
            for b in e.bullets:
                out.append({"id": b.id, "kind": "experience", "context": f"{e.org} · {e.role}", "text": b.text})
        for p in self.projects:
            for b in p.bullets:
                out.append({"id": b.id, "kind": "project", "context": f"{p.name}（{'/'.join(p.stack)}）", "text": b.text})
        for s in self.skills:
            out.append({"id": s.id, "kind": "skill", "context": f"技能自评：{s.claimedLevel}", "text": s.detail or s.name})
        return out


def empty_resume(name: str, profile_id: str) -> dict:
    return Resume(basics=Basics(name=name), x_meta=XMeta(profileId=profile_id)).model_dump(by_alias=True)