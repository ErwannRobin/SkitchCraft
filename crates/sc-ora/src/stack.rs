//! `stack.xml` parsing into a tree of stacks and layer references.

use std::collections::{BTreeSet, HashMap};

use quick_xml::events::{BytesStart, Event};
use quick_xml::{Reader, XmlVersion};

use crate::error::OraError;
use crate::model::Limits;

pub(crate) const MAX_DEPTH: usize = 32;

pub(crate) type Attrs = HashMap<String, String>;

pub(crate) enum Node {
    Layer(Attrs),
    Stack(StackSpec),
}

#[derive(Default)]
pub(crate) struct StackSpec {
    pub attrs: Attrs,
    /// Top-most first, as in the file.
    pub children: Vec<Node>,
}

pub(crate) struct ParsedStack {
    pub width: u32,
    pub height: u32,
    pub root: StackSpec,
}

const KNOWN_ATTRS: &[&str] = &[
    "src",
    "name",
    "x",
    "y",
    "opacity",
    "visibility",
    "composite-op",
    "isolation",
    "selected",
    "edit-locked",
    "w",
    "h",
    "version",
    "xres",
    "yres",
];

fn attrs_of(
    e: &BytesStart<'_>,
    element: &str,
    warnings: &mut Vec<String>,
    seen: &mut BTreeSet<String>,
) -> Result<Attrs, OraError> {
    let mut map = Attrs::new();
    for a in e.attributes() {
        let a = a.map_err(|err| OraError::Xml(err.to_string()))?;
        let key = a.key.as_ref().to_owned();
        let value = a
            .normalized_value(XmlVersion::Implicit1_0)
            .map_err(|err| OraError::Xml(err.to_string()))?
            .into_owned();
        if !KNOWN_ATTRS.contains(&key.as_str()) && seen.insert(format!("{element}@{key}")) {
            warnings.push(format!("ignored unknown attribute `{key}` on <{element}>"));
        }
        map.insert(key, value);
    }
    Ok(map)
}

pub(crate) fn parse(
    xml: &[u8],
    limits: &Limits,
    warnings: &mut Vec<String>,
) -> Result<ParsedStack, OraError> {
    let text = std::str::from_utf8(xml).map_err(|e| OraError::Xml(e.to_string()))?;
    let mut reader = Reader::from_str(text);
    let mut seen = BTreeSet::new();

    let mut image_attrs: Option<Attrs> = None;
    let mut root: Option<StackSpec> = None;
    let mut open: Vec<StackSpec> = Vec::new();
    // Depth of an ignored subtree, and whether we are inside <image>.
    let mut skip = 0usize;
    let mut in_image = false;
    let mut layer_count = 0usize;

    loop {
        let event = reader
            .read_event()
            .map_err(|e| OraError::Xml(e.to_string()))?;
        let (e, empty) = match event {
            Event::Eof => break,
            Event::Start(e) => (e, false),
            Event::Empty(e) => (e, true),
            Event::End(_) => {
                if skip > 0 {
                    skip -= 1;
                } else if let Some(done) = open.pop() {
                    match open.last_mut() {
                        Some(parent) => parent.children.push(Node::Stack(done)),
                        None if root.is_none() => root = Some(done),
                        None => warnings.push("ignored extra top-level <stack>".into()),
                    }
                } else {
                    in_image = false;
                }
                continue;
            }
            _ => continue,
        };
        if skip > 0 {
            if !empty {
                skip += 1;
            }
            continue;
        }
        let name = e.local_name().as_ref().to_owned();
        match (name.as_str(), in_image) {
            ("image", false) if image_attrs.is_none() => {
                image_attrs = Some(attrs_of(&e, "image", warnings, &mut seen)?);
                in_image = !empty;
            }
            ("stack", true) => {
                if open.len() >= MAX_DEPTH {
                    return Err(OraError::Invalid("stacks are nested too deeply".into()));
                }
                let spec = StackSpec {
                    attrs: attrs_of(&e, "stack", warnings, &mut seen)?,
                    children: Vec::new(),
                };
                if empty {
                    match open.last_mut() {
                        Some(parent) => parent.children.push(Node::Stack(spec)),
                        None if root.is_none() => root = Some(spec),
                        None => warnings.push("ignored extra top-level <stack>".into()),
                    }
                } else {
                    open.push(spec);
                }
            }
            ("layer", true) if !open.is_empty() => {
                layer_count += 1;
                if layer_count > limits.max_layers {
                    return Err(OraError::LimitExceeded(format!(
                        "more than {} layers",
                        limits.max_layers
                    )));
                }
                let attrs = attrs_of(&e, "layer", warnings, &mut seen)?;
                if let Some(parent) = open.last_mut() {
                    parent.children.push(Node::Layer(attrs));
                }
                if !empty {
                    skip = 1;
                }
            }
            _ => {
                warnings.push(format!("ignored unknown element <{name}>"));
                if !empty {
                    skip = 1;
                }
            }
        }
    }

    let image_attrs = image_attrs.ok_or_else(|| OraError::Xml("missing <image> element".into()))?;
    let dim = |key: &str| -> Result<u32, OraError> {
        image_attrs
            .get(key)
            .and_then(|v| v.trim().parse::<u32>().ok())
            .filter(|&v| v > 0)
            .ok_or_else(|| OraError::Invalid(format!("<image> has no valid `{key}`")))
    };
    let (width, height) = (dim("w")?, dim("h")?);
    if width as u64 * height as u64 > limits.max_canvas_pixels {
        return Err(OraError::LimitExceeded(format!(
            "canvas {width}x{height} exceeds {} pixels",
            limits.max_canvas_pixels
        )));
    }
    let root = root.ok_or_else(|| OraError::Invalid("missing root <stack>".into()))?;
    Ok(ParsedStack {
        width,
        height,
        root,
    })
}
