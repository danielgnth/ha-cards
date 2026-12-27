"""Write the TypeScript types for what Python and the frontend tell each other.

Understands just what `protocol.py`, `drafts.py` and `model.py` use, and refuses
everything else.
"""

import ast
from pathlib import Path
import sys
from typing import Final

ROOT: Final = Path(__file__).parent.parent
PYTHON: Final = ROOT / "custom_components" / "room_panels"
FRONTEND: Final = ROOT / "frontend" / "src"
DOMAIN: Final = FRONTEND / "shared" / "domain"
TARGETS: Final = {
    PYTHON / "rooms" / "protocol.py": DOMAIN / "protocol.generated.ts",
    PYTHON / "rooms" / "drafts.py": FRONTEND / "pages/editor/protocol.generated.ts",
    PYTHON / "areas" / "house" / "model.py": DOMAIN / "house.generated.ts",
}

# The drafts with defaults, and what they are called in `models.py`.
MODELS: Final = {
    "SharedConfig": "RoomConfig",
    "RoomConfig": "RoomConfig",
    "DraftSection": "SectionConfig",
}

NAMES: Final = {
    "str": "string",
    "int": "number",
    "float": "number",
    "bool": "boolean",
    "None": "null",
}


class UnsupportedError(Exception):
    """Something this script does not know how to translate."""

    def __init__(self, node: ast.AST) -> None:
        super().__init__(f"line {getattr(node, 'lineno', '?')}: {ast.unparse(node)}")


def constant(node: ast.expr) -> str:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return f'"{node.value}"'
    raise UnsupportedError(node)


def elements(node: ast.expr) -> list[ast.expr]:
    return node.elts if isinstance(node, ast.Tuple) else [node]


def translate(node: ast.expr) -> str:
    """Return a Python type in TypeScript."""
    match node:
        case ast.Constant(value=None):
            return "null"
        case ast.Name(id=name):
            return NAMES.get(name, name)
        case ast.BinOp(left=left, op=ast.BitOr(), right=right):
            return f"{translate(left)} | {translate(right)}"
        case ast.Subscript(value=ast.Name(id="Literal"), slice=values):
            return " | ".join(constant(value) for value in elements(values))
        case ast.Subscript(value=ast.Name(id="list"), slice=item):
            inner = translate(item)
            return f"readonly {f'({inner})' if ' ' in inner else inner}[]"
        case ast.Subscript(value=ast.Name(id="tuple"), slice=items):
            return f"readonly [{', '.join(map(translate, elements(items)))}]"
        case ast.Subscript(
            value=ast.Name(id="dict"), slice=ast.Tuple(elts=[key, item])
        ):
            return f"Readonly<Partial<Record<{translate(key)}, {translate(item)}>>>"
    raise UnsupportedError(node)


def text_of(node: ast.stmt | None) -> str | None:
    """Return the text of a string that stands on its own, as below a field."""
    match node:
        case ast.Expr(value=ast.Constant(value=str(text))):
            return " ".join(text.split())
    return None


def described(text: str | None, line: str, indent: str = "") -> list[str]:
    return [*([f"{indent}/** {text} */"] if text else []), f"{indent}{line}"]


def with_text(body: list[ast.stmt]) -> list[tuple[ast.stmt, str | None]]:
    following = [*body[1:], None]
    return [
        (node, text_of(after))
        for node, after in zip(body, following, strict=True)
        if text_of(node) is None
    ]


def interface(node: ast.ClassDef) -> list[str]:
    bases = [base.id for base in node.bases if isinstance(base, ast.Name)]
    parents = [base for base in bases if base != "TypedDict"]
    is_partial = any(keyword.arg == "total" for keyword in node.keywords)
    extends = f" extends {', '.join(parents)}" if parents else ""
    exported = "" if node.name.startswith("_") else "export "
    lines = described(
        " ".join((ast.get_docstring(node) or "").split()) or None,
        f"{exported}interface {node.name}{extends} {{",
    )
    for field, text in with_text(node.body):
        if not isinstance(field, ast.AnnAssign) or not isinstance(
            field.target, ast.Name
        ):
            raise UnsupportedError(field)
        kind, is_optional = field.annotation, is_partial
        if isinstance(kind, ast.Subscript) and ast.unparse(kind.value) == "NotRequired":
            kind, is_optional = kind.slice, True
        mark = "?" if is_optional else ""
        line = f"readonly {field.target.id}{mark}: {translate(kind)};"
        lines += described(text, line, "  ")
    return [*lines, "}", ""]


def values(node: ast.AnnAssign) -> list[str]:
    """Return a constant: its own strings, all of a `Literal`, or groups of strings."""
    match node:
        case ast.AnnAssign(target=ast.Name(id=name), value=ast.Dict() as groups):
            return [
                f"export const {name} = {{",
                *(
                    f"  {ast.literal_eval(key)}: [{', '.join(map(constant, items))}],"
                    for key, items in rows(groups)
                ),
                "} as const;",
            ]
        case ast.AnnAssign(target=ast.Name(id=name), value=ast.Tuple(elts=items)):
            return [
                f"export const {name} = [",
                *(f"  {constant(i)}," for i in items),
                "] as const;",
            ]
        case ast.AnnAssign(
            target=ast.Name(id=name),
            value=ast.Call(args=[ast.Attribute(value=ast.Name(id=kind))]),
        ):
            literal = LITERALS[kind]
            return [
                f"export const {name} = [",
                *(f"  {value}," for value in literal),
                "] as const;",
            ]
    raise UnsupportedError(node)


def rows(groups: ast.Dict) -> list[tuple[ast.expr, list[ast.expr]]]:
    return [
        (key, elements(value))
        for key, value in zip(groups.keys, groups.values, strict=True)
        if key is not None
    ]


LITERALS: dict[str, list[str]] = {}


def defaults() -> list[str]:
    """Return what the models take for a missing setting, if a form can show it."""
    drafts = classes(PYTHON / "rooms" / "drafts.py")
    models = classes(PYTHON / "rooms" / "models.py")
    lines = ["/** What a missing setting means. Only to show it, never to store it. */"]
    lines += ["export const DEFAULTS = {"]
    for draft, model in MODELS.items():
        settings = {name for name, _ in assigned(drafts[draft])}
        lines.append(f"  {draft}: {{")
        for name, value in assigned(models[model]):
            match value:
                case ast.Constant(value=bool() | int() as shown) if name in settings:
                    lines.append(f"    {name}: {str(shown).lower()},")
                case ast.Constant(value=str() as shown) if name in settings:
                    lines.append(f'    {name}: "{shown}",')
                case ast.Tuple(elts=[]) if name in settings:
                    lines.append(f"    {name}: [],")
        lines.append("  },")
    kinds = "; ".join(f"{draft}: Partial<{draft}>" for draft in MODELS)
    return [*lines, f"}} as const satisfies {{ {kinds} }};", ""]


def classes(source: Path) -> dict[str, ast.ClassDef]:
    body = ast.parse(source.read_text()).body
    return {node.name: node for node in body if isinstance(node, ast.ClassDef)}


def assigned(node: ast.ClassDef) -> list[tuple[str, ast.expr | None]]:
    return [
        (field.target.id, field.value)
        for field in node.body
        if isinstance(field, ast.AnnAssign) and isinstance(field.target, ast.Name)
    ]


def convert(source: Path) -> str:
    lines = [
        f"/** Generated from `{source.relative_to(ROOT)}`. Run `pnpm generate`. */",
        "",
    ]
    for node, text in with_text(ast.parse(source.read_text()).body):
        match node:
            case ast.ImportFrom(module="protocol", names=names):
                imported = ", ".join(sorted(name.name for name in names))
                lines += [f'import type {{ {imported} }} from "#shared/domain";', ""]
            case ast.ImportFrom(
                module="custom_components.room_panels.areas.house.model", names=names
            ):
                imported = ", ".join(sorted(name.name for name in names))
                lines += [f'import type {{ {imported} }} from "./house.generated";', ""]
            case ast.ImportFrom(module=module, level=0) if not str(module).startswith(
                "custom_components"
            ):
                continue
            case ast.TypeAlias(name=ast.Name(id=name), value=value):
                if isinstance(value, ast.Subscript):
                    LITERALS[name] = translate(value).split(" | ")
                lines += [
                    *described(text, f"export type {name} = {translate(value)};"),
                    "",
                ]
            case ast.AnnAssign():
                first, *others = values(node)
                lines += [*described(text, first), *others, ""]
            case ast.ClassDef():
                lines += interface(node)
            case _:
                raise UnsupportedError(node)
    if source.name == "drafts.py":
        lines += defaults()
    return "\n".join(lines)


def main() -> None:
    is_check = "--check" in sys.argv[1:]
    for source, target in TARGETS.items():
        content = convert(source)
        if not is_check:
            target.write_text(content)
        elif not target.exists() or target.read_text() != content:
            sys.exit(f"{target.relative_to(ROOT)} is outdated. Run `pnpm generate`.")


if __name__ == "__main__":
    main()
