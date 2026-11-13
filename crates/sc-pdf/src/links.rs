//! The links of a page: what the app says they are is what the saved page gets.

use lopdf::{Dictionary, Document, Object, ObjectId, StringFormat, dictionary};

use crate::real;

/// Where a link goes.
#[derive(Debug, Clone, PartialEq)]
pub enum LinkTarget {
    /// A web or mail address (http, https, mailto).
    Url(String),
    /// A page of the same document, 0-based.
    Page(usize),
}

/// One link of a page: its box in picture pixels (x, y, width, height from the top left of the picture the page was
/// rendered as, the same space as `LineEdit::bbox`), and where it goes.
#[derive(Debug, Clone, PartialEq)]
pub struct LinkOut {
    pub rect: [f64; 4],
    pub target: LinkTarget,
}

/// A link ready to be written: its box in the page's default user space (x1, y1, x2, y2) and its target.
pub(crate) struct PageLink<'a> {
    pub rect: [f64; 4],
    pub target: &'a LinkTarget,
}

/// Whether the annotation (inline or behind a reference) is a link.
fn is_link(doc: &Document, entry: &Object) -> bool {
    let dict = match entry {
        Object::Dictionary(d) => Some(d),
        Object::Reference(r) => doc.get_dictionary(*r).ok(),
        _ => None,
    };
    dict.and_then(|d| d.get(b"Subtype").ok())
        .and_then(|s| s.as_name().ok())
        .is_some_and(|n| n == b"Link")
}

/// An address that may go into the file: web or mail, plain ASCII, no control characters.
fn writable_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    ["http://", "https://", "mailto:"]
        .iter()
        .any(|p| lower.starts_with(p))
        && url.bytes().all(|b| b.is_ascii_graphic() || b == b' ')
}

/// Makes the page's link annotations exactly `links`. Other annotations stay when `keep_others` is set (the page's
/// own ones are looked at as they are; a flattened page has none). A link that cannot be written (an address that is
/// not web or mail, a page that does not exist) is left out.
pub(crate) fn rewrite(
    doc: &mut Document,
    page: ObjectId,
    pages: &[ObjectId],
    links: &[PageLink],
    keep_others: bool,
) {
    let mut annots: Vec<Object> = Vec::new();
    if keep_others {
        let existing = match doc
            .get_dictionary(page)
            .ok()
            .and_then(|d| d.get(b"Annots").ok())
        {
            Some(Object::Array(a)) => a.clone(),
            Some(Object::Reference(r)) => match doc.get_object(*r) {
                Ok(Object::Array(a)) => a.clone(),
                _ => Vec::new(),
            },
            _ => Vec::new(),
        };
        annots.extend(existing.into_iter().filter(|e| !is_link(doc, e)));
    }
    for l in links {
        let [x1, y1, x2, y2] = l.rect;
        if ![x1, y1, x2, y2].iter().all(|v| v.is_finite()) {
            continue;
        }
        let mut annot: Dictionary = dictionary! {
            "Type" => "Annot",
            "Subtype" => "Link",
            "Rect" => vec![
                real(x1.min(x2)),
                real(y1.min(y2)),
                real(x1.max(x2)),
                real(y1.max(y2)),
            ],
            "Border" => vec![0.into(), 0.into(), 0.into()],
            "F" => 4,
            "P" => page,
        };
        match l.target {
            LinkTarget::Url(url) if writable_url(url) => {
                annot.set(
                    "A",
                    dictionary! {
                        "S" => "URI",
                        "URI" => Object::String(url.clone().into_bytes(), StringFormat::Literal),
                    },
                );
            }
            LinkTarget::Page(n) => {
                let Some(&target) = pages.get(*n) else {
                    continue;
                };
                annot.set("Dest", vec![Object::Reference(target), "Fit".into()]);
            }
            LinkTarget::Url(_) => continue,
        }
        annots.push(Object::Reference(doc.add_object(annot)));
    }
    if let Ok(dict) = doc.get_dictionary_mut(page) {
        if annots.is_empty() {
            dict.remove(b"Annots");
        } else {
            dict.set("Annots", Object::Array(annots));
        }
    }
}
