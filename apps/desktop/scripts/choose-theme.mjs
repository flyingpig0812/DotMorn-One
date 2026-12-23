export async function chooseTheme(page, name) {
  await page.getByRole('button', { name: '切换主题', exact: true }).click();
  const menu = page.getByRole('menu', { name: '颜色主题' });
  await menu.getByRole('menuitemradio', { name, exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
}
