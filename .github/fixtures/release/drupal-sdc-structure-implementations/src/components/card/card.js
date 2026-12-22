import cardIcon from '../../../assets/images/canonical.svg?url&no-inline';
import { label } from '../../shared/card-shared.js';
import template from './card.twig';

document.documentElement.dataset.fixtureIcon = cardIcon;
document.documentElement.addEventListener('click', async () => {
  const { description } = await import('../../shared/card-lazy.js');
  document.documentElement.dataset.fixtureDescription = description;
});

export default template({
  heading: label,
  content: 'Rendered from a Twig include.',
});
