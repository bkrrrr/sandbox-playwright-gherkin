Feature: Strict mode violation
  "I tick the checkbox" clicks getByRole('checkbox'), which finds two checkboxes.

  Scenario: Two todos, one checkbox meant
    Given I am signed in as "ada"
    When I add these todos:
      | Write tests |
      | Ship it     |
    And I tick the checkbox
    Then the counter should say "1 item left"
