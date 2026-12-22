---
"react-live": patch
---

Keep the user's edits in the preview when `scope`, `transformCode`, `noInline`, or `enableTypeScript` changes. Before, `LiveProvider` rendered the original `code` prop again, so with an inline `scope={{ ... }}` any parent re-render reverted the preview while the editor still showed the edited code.
