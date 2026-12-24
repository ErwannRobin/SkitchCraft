// The texts of the share page and its error pages (src/share-public.js, issue #287 §3.4). The Worker writes the page in
// the visitor's language (no script needed to read it); the page's script (share-page.js) gets the few texts it needs
// in the page itself, as JSON, so that it never loads a whole locale file. Every text here is a key of the locale files
// (scripts/i18n.mjs reads the key('…') calls). No DOM: the Worker imports this file.
const key = (s) => s;

/** Written by the Worker. */
export const PAGE_TEXTS = [
  key('Skip to content'), key('Sections'), key('Features'), key('Compare'), key('Changelog'), key('FAQ'), key('Menu'), key('Language'), key('Dark mode'), key('Shared picture'), key('Shared with SkitchCraft'), key('Annotated with SkitchCraft'),
  key('Shared {ago}'), key('Opens the picture full screen'),
  key('Copy link'), key('Download'), key('More ways to use it'), key('Copy image link'), key('Copy Markdown'),
  key('Copy HTML'), key('Copy command line'), key('Image link'), key('Markdown'), key('HTML'), key('Command line'),
  key('Made with SkitchCraft'),
  key('Free screenshot annotation for macOS, Windows and Linux. Capture, point at what matters, hide what is private, and share a link in one click.'),
  key('Download for macOS'), key('Download for Windows'), key('Download for Linux'), key('Get SkitchCraft'),
  key('Other systems'), key('Anyone with the link can see this picture.'), key('Report'), key('Privacy policy'),
  key('Pictures shared from this device are only visible to people who have their link.'),
  // The alternative text, from the annotations (only what the picture shows).
  key('Picture with annotations: {list}'), key('note “{text}”'), key('arrow'), key('rectangle'), key('ellipse'),
  key('numbered marker'), key('stamp'), key('emoji'), key('highlight'), key('hidden area'), key('drawing'),
  key('inserted picture'), key('spotlight'), key('magnifier'), key('annotation'),
  // The report form (/s/<id>/report), which works without script.
  key('Report this picture'), key('What is wrong with it?'), key('It shows private information about me'),
  key('It is illegal or abusive'), key('It infringes my rights (copyright, trademark)'), key('Something else'),
  key('Tell us more (optional)'), key('Your e-mail address (optional, for our answer)'), key('Send the report'),
  key('Back to the picture'), key('Thank you, we got your report'),
  key('We look at every report. Pictures that are illegal or abusive are removed.'),
  key('You sent many reports in a short time. Try again later.'),
  // Error pages: 410 (never the title), 404, 429, 503.
  key('This picture was deleted'), key('Its owner deleted it, so this link will not work again.'),
  key('Ask the person who sent you the link for a new one.'), key('This link expired'),
  key('Nobody viewed it for {months} months, so the picture was deleted.'), key('This picture was removed'),
  key('It broke the rules of SkitchCraft Cloud and was taken down after a report.'), key('Read the rules'),
  key('There is no picture at this address'), key('Check the link: a letter may be missing or wrong.'),
  key('Go to the home page'), key('Too many requests'),
  key('This picture was opened very often in a short time. Wait a moment, then try again.'),
  key('Try again in {wait}'), key('Try again'), key('SkitchCraft Cloud is unavailable for a moment'),
  key('The picture is safe and its link still works. We are on it: try again in a few minutes.'),
];

/** Read by the page's script, from the JSON the Worker writes into the page. */
export const SCRIPT_TEXTS = [
  key('Copied'), key('Could not copy: select the text below instead.'),
  key('Zoom in'), key('Zoom out'), key('Fit'), key('Close'), key('Scroll or pinch to zoom, drag to move, Esc to close.'),
  key('Your picture'), key('Page views: {n}'), key('File views: {n}'), key('Expires {date}'),
  key('Kept while you subscribe'), key('Rename'), key('Delete'), key('Open in SkitchCraft'),
  key('SkitchCraft did not open?'), key('Download the editable file'), key('Get SkitchCraft'),
  key('Your views and actions could not be loaded. The page works as usual.'), key('Try again'),
  key('You are offline. Rename and Delete need a connection.'), key('Delete this picture?'),
  key('The link stops working for everyone within minutes. Its editable copy is deleted too. This cannot be undone.'),
  key('Cancel'), key('Delete picture'), key('Picture deleted'),
  key('The link stops working within minutes. People who open it will see that the picture is gone.'),
  key('Go to your library'), key('Title'), key('Save'), key('Renamed'), key('That did not work. Try again.'),
  key('Try again in {wait}'), key('You can try again now'),
];
