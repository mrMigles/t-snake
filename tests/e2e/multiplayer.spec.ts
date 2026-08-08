import { expect, test } from '@playwright/test';

test('two local players can join, start, steer and reach match results', async ({ browser }) => {
  const room = `e2e-${Date.now()}`;
  const sergeyContext = await browser.newContext({ viewport: { width: 430, height: 820 } });
  const alexContext = await browser.newContext({ viewport: { width: 430, height: 820 } });
  const sergey = await sergeyContext.newPage();
  const alex = await alexContext.newPage();

  await sergey.goto(`/?devRoom=${room}&devUser=Sergey`);
  await expect(sergey.getByTestId('lobby')).toBeVisible();
  await alex.goto(`/?devRoom=${room}&devUser=Alex`);
  await expect(alex.getByTestId('lobby')).toBeVisible();

  await expect(sergey.getByTestId('player-row')).toHaveCount(2);
  await expect(sergey.getByTestId('lobby')).toContainText('Sergey');
  await expect(sergey.getByTestId('lobby')).toContainText('Alex');
  await expect(alex.getByTestId('lobby')).toContainText('Sergey');
  await expect(alex.getByTestId('lobby')).toContainText('Alex');

  await sergey.getByTestId('start-match').click();
  await Promise.all([
    expect(sergey.getByTestId('arena').locator('canvas')).toBeVisible(),
    expect(alex.getByTestId('arena').locator('canvas')).toBeVisible()
  ]);
  await sergey.keyboard.press('ArrowUp');

  await expect(sergey.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  await expect(alex.getByTestId('results')).toBeVisible({ timeout: 10_000 });
  await expect(sergey.getByTestId('results')).toContainText('WINS');
  await expect(sergey.getByTestId('rematch')).toBeVisible();

  await Promise.all([sergeyContext.close(), alexContext.close()]);
});
