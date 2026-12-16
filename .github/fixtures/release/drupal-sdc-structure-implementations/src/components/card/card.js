import template from './card.twig';
import { label } from '../../shared/card-shared.js';

export default template({
  heading: label,
  content: 'Rendered from a Twig include.',
});
