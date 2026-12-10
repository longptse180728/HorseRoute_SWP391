const assert = require('node:assert/strict');

async function auditActionGroups(page, label = '') {
  const result = await page.evaluate(() => {
    const issues = [], groups = [];
    for (const group of document.querySelectorAll('.hr-action-group')) {
      const buttons = [...group.querySelectorAll(':scope > button, :scope > a, :scope > .hr-tooltip-anchor > button, :scope > .hr-popover-anchor > button, :scope > .hr-action-item > button')]
        .filter(button => button.getClientRects().length && getComputedStyle(button).visibility !== 'hidden');
      if (!buttons.length || !group.getClientRects().length) continue;
      const rects = buttons.map(button => button.getBoundingClientRect());
      const name = buttons.map(button => button.textContent.trim()).join(' / ');
      const sameRow = rects.every(rect => Math.abs(rect.top - rects[0].top) < 2);
      if (Math.max(...rects.map(r => r.width)) - Math.min(...rects.map(r => r.width)) > 2) issues.push(name + ': unequal widths');
      if (sameRow && Math.max(...rects.map(r => r.height)) - Math.min(...rects.map(r => r.height)) > 2) issues.push(name + ': unequal heights');
      for (let i = 0; i < rects.length; i++) {
        const rect = rects[i];
        const min = group.classList.contains('hr-action-group--compact') && innerWidth > 600 ? 36 : 44;
        if (rect.height < min - 1) issues.push(name + ': short touch target');
        let inScrollArea = false;
        for (let parent = group.parentElement; parent; parent = parent.parentElement) {
          if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth) { inScrollArea = true; break; }
        }
        if (!inScrollArea && (rect.left < -1 || rect.right > innerWidth + 1)) issues.push(name + ': viewport overflow');
        if (buttons[i].scrollHeight > buttons[i].clientHeight + 2) issues.push(name + ': clipped label');
        if (i && (sameRow ? rect.left - rects[i - 1].right : rect.top - rects[i - 1].bottom) < 8 - 1) issues.push(name + ': missing gutter ' + JSON.stringify(rects.map(r => ({ x: r.x, y: r.y, w: r.width, h: r.height }))));
      }
      groups.push({ name, widths: rects.map(r => Math.round(r.width)), heights: rects.map(r => Math.round(r.height)) });
    }
    return { issues, groups };
  });
  assert.deepEqual(result.issues, [], `Action layout ${label}: ${JSON.stringify(result.issues)}`);
  return result.groups;
}
module.exports = { auditActionGroups };
