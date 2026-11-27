Feature: Todo list
  As a busy person
  I want a list of things to do
  So that nothing slips

  Scenario: Wrong password shows an error
    Given I open the app
    When I sign in as "ada" with password "hunter2"
    Then I should see the error "Wrong username or password"

  Scenario: Add a todo
    Given I am signed in as "ada"
    When I add the todo "Buy milk"
    Then I should see "Buy milk"
    And the counter should say "1 item left"

  Scenario: Complete and filter
    Given I am signed in as "grace"
    When I add these todos:
      | Write tests |
      | Ship it     |
    And I complete "Write tests"
    Then "Write tests" should be marked done
    And the counter should say "1 item left"
    When I filter by "Completed"
    Then the list should have 1 item

  Scenario Outline: Add and delete
    Given I am signed in as "<user>"
    When I add the todo "<keep>"
    And I add the todo "<drop>"
    And I delete "<drop>"
    Then the list should have 1 item
    And I should not see "<drop>"

    Examples:
      | user  | keep         | drop       |
      | ada   | Feed the cat | Nap        |
      | linus | Fix bug      | Rewrite it |
